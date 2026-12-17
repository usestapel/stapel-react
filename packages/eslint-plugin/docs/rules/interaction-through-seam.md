# `stapel/interaction-through-seam`

> Everything that reacts to a person goes through the interaction seam, which
> sends the analytics event and carries the test id in one place.

- **Type:** problem
- **Presets:** `canon` (`error`). Not in `recommended` / `strict` / `tailwind`.
- **Supersedes (in `canon`):** `interaction-needs-event` and its alias
  `clickable-needs-event`, which are off there. Their free-text opt-out
  (`data-analytics="none"` + any reason) is what this rule removes.
- **Fixable:** only `onX={tracked(event, props, handler)}` →
  `{...ix(event, { onX: handler }, { props })}`, and only when a binding named
  `ix` is in scope.

## The seam

```tsx
const ix = useInteraction();
<Button {...ix(appealOpened, { onClick: open }, { key: appeal.id, props: { state } })} />
<Input {...ix.field(replyEdited, { onChange })} />                 // one edit on blur
<button {...ix.flow(signInSubmit, { onClick: submit })} />          // the flow machine records
<textarea {...ix.untracked(replyDraft, "typing", { onChange })} />  // records nothing, closed reason
<div className="overflow-y-auto" {...ix.scroll(listScrolled)} />
useSwipeable(ix.handlers(rowSwiped, { onSwipedLeft: archive }))
useHotkeys("mod+k", ix.handlers(paletteOpened, { onKeyDown: open }).onKeyDown)
```

`ix` is any binding initialised by `useInteraction()` (setting
`interactionHook`), and any identifier named `ix` (setting
`interactionNames`) — a component that receives the seam as a prop. A value
taken from a seam result in the same file also counts: `const h = ix(…)` then
`onClick={h.onClick}`, or the rest of `const { "data-testid": id, ...h } = ix(…)`.

## What counts

The tables of `lib/interactions.js`, widened to owner rule 4 ("everything that
reacts to a user action"):

| Kind | Props | Seam form |
|---|---|---|
| pointer, keyboard, submit, drag, gesture, scroll action, selection, action | the `interaction-needs-event` tables (`onClick`, `onKeyDown`, `onSubmit`, `onFinish`, `onDrop`, `onSwiped*`, `onLoadMore`, antd `Switch`/`Select`/… `onChange`, `Popconfirm` `onConfirm`, …) | `ix(…)` |
| action (dismissals) | `Modal` `onOk` / `onCancel`, `Drawer` `onClose` | `ix(…)` |
| typing | `onChange` / `onInput` of a text field: `<input>` of a text type, `<textarea>`, `Input`, `Input.*`, `TextArea`, `InputNumber`, `AutoComplete`, `Mentions` | `ix.field(…)` or `ix.untracked(mark, "typing", …)` |
| scroll | `onScroll` on a DOM element or a listed component | `ix.scroll(event)` or `ix.untracked(mark, "passthrough" \| "stream", …)` |
| stream (option `streams`, default on) | `onPointerMove/Enter/Leave/Over/Out`, `onMouseMove/Enter/Leave/Over/Out`, `onTouchMove`, `onDrag`, `onDragOver/Enter/Leave`, `onWheel` | `ix.untracked(mark, "stream", …)` |

The leaf principle, the forwarded-parameter exemption and the decorative
handler exemption are those of `interaction-needs-event`: a generic callback
(`onConfirm`, `onToggle`, …) on one of the repo's own components is plumbing;
a prop that only forwards a parameter of the enclosing function to an own
component is carried by the leaf; a handler whose whole body is
`e.stopPropagation()` / `e.preventDefault()` is exempt. Focus and blur are not
counted (`ix.field` takes them).

## Reports

| Message | When |
|---|---|
| `rawHandler` | a counting handler written as an attribute (each one, also next to a seam spread) |
| `optOut` | a `data-analytics` or `data-analytics-reason` attribute, whatever its value |
| `hookRaw` | `useSwipeable` / `useDrag` / `useGesture` / … given an options object with raw handlers; `useHotkeys` / `useHotkey` / `useKeyboardShortcut` given a raw handler |
| `rawListener` | `addEventListener` with a literal user event (`click`, `dblclick`, `auxclick`, `contextmenu`, `pointer*`, `mousedown`, `mouseup`, `touch*`, `key*`, `wheel`, `scroll`, `drag*`, `drop`) outside `listenerFiles` (default `**/analytics/**`, `**/hooks/use*.{ts,tsx}`) |
| `overflow` | an element whose static class holds `overflow-(x-\|y-)?(auto\|scroll)` (variants and `!` stripped), or whose inline `style` sets `overflow` / `overflowX` / `overflowY` to `auto` / `scroll`, with no `ix.scroll` and no `ix.untracked(…, "overflow", …)` spread |
| `badReason` | `ix.untracked` whose reason is not one of the literals `"typing"`, `"stream"`, `"passthrough"`, `"overflow"` |
| `twoCounting` | a second handler in one `ix(…)` handlers object (the seam counts one and passes the rest through unrecorded); `ix.handlers` may take several |
| `propsReadsInput` | inside the `props` function of `ix` / `ix.handlers` / `ix.field` / …, a read of `.value`, `.target`, `.currentTarget`, `.clipboardData`, `.dataTransfer`, `.textContent`, `.innerText`, or a destructuring of them |
| `textFieldNeedsField` | a text field's `onChange` / `onInput` passed to `ix(…)` (records a keystroke) |
| `doubleCount` | a `form` / `Form` whose `onSubmit` / `onFinish` goes through `ix` and a submit button inside it (`<button>` without a type or `type="submit"`, `<Button htmlType="submit">`) whose `onClick` goes through `ix` too; a `Switch` / `Checkbox` / `Radio` with both `onChange` and `onClick` through `ix` |

Options: `listenerFiles`, `streams` (default `true`), `overflow` (default
`true`), `extraProps`, `components`, `ignoreProps` (as in
`interaction-needs-event`).

## Cannot see

- Props spread from a variable that is not a same-file seam result
  (`{...rest}`, `{...props}`): neither its handlers nor whether it came from
  `ix`.
- Handlers attached through a ref by a third-party library, and
  `React.createElement`.
- An unlisted third-party component's `onChange` / `onSelect` (add a row with
  `components`), and a callback named outside the tables.
- Overflow set in a `.css` file, by a class computed at run time, or inside a
  third-party component.
- `addEventListener` with a computed event name, and listeners added by
  libraries.
- Whether an `ix` handlers object built elsewhere (`ix(ev, handlers)`) has two
  handlers; a props function passed by name.
- A submit button rendered by another component than the form's own JSX.
- That the event passed to `ix` is the right one for the act.
