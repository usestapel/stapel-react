// The interaction vocabulary of `stapel/interaction-needs-event`: WHICH props
// and hooks stand for a user act that must carry an analytics event, and which
// deliberately do not. Data, not branches — extending the rule to a new
// component library or a new gesture is a row here (or an option / the
// `settings.stapel.interactions` override), never a new `if` in the rule.
//
// The line (also written into docs/rules/interaction-needs-event.md):
//
//   COUNTS      a prop that fires ONCE when a person completes a deliberate act:
//               press, pick, commit, drop, swipe, submit, toggle, load-more.
//   DOES NOT    a prop that streams (move/over/scroll/hover/focus/blur), types
//               (text-field change/input/search-as-you-type), dismisses
//               (onClose/onCancel/onOpenChange), or reports state back
//               (onLoad/onError/onTimeUpdate/onReady). Tracking those either
//               drowns the funnel in noise (a drag emits hundreds of
//               onDragOver) or records a keystroke instead of an intent.

/**
 * Props valid on ANY element, DOM or component: prop -> interaction kind.
 * `leaf: true` marks the generic selection/action callbacks (`onConfirm`,
 * `onToggle`, …): they count on DOM elements and on components of the explicit
 * third-party table only. On one of the repo's own components such a prop is
 * plumbing — the element that really receives the interaction carries the
 * event (the leaf principle, see the rule doc).
 * `legacy: true` marks the set `clickable-needs-event` shipped with, so the old
 * rule id keeps its exact behaviour.
 */
export const GLOBAL_PROPS = {
  // pointer / click — one press
  onClick: { kind: "pointer", legacy: true },
  onDoubleClick: { kind: "pointer", legacy: true },
  onMouseDown: { kind: "pointer", legacy: true },
  onMouseUp: { kind: "pointer", legacy: true },
  onPointerDown: { kind: "pointer", legacy: true },
  onPointerUp: { kind: "pointer", legacy: true },
  onTouchStart: { kind: "pointer", legacy: true },
  onTouchEnd: { kind: "pointer", legacy: true },
  onAuxClick: { kind: "pointer" },
  onContextMenu: { kind: "pointer" },
  onPress: { kind: "pointer" },
  onPressEnd: { kind: "pointer" },
  onLongPress: { kind: "pointer" },
  onTap: { kind: "pointer" },
  onDoubleTap: { kind: "pointer" },

  // keyboard — a handler bound to a key. Typing in a field is not statically
  // separable from a shortcut, so the element carries the decision (an
  // outcome, or data-analytics="none" + reason "typing").
  onKeyDown: { kind: "keyboard", legacy: true },
  onKeyUp: { kind: "keyboard", legacy: true },
  onKeyPress: { kind: "keyboard", legacy: true },

  // form submit
  onSubmit: { kind: "submit", legacy: true },
  onFinish: { kind: "submit" }, // antd Form / Input.OTP
  onReset: { kind: "submit" },

  // drag and drop — the commit points only (start/end/drop)
  onDragStart: { kind: "drag" },
  onDragEnd: { kind: "drag" },
  onDrop: { kind: "drag" },
  onReorder: { kind: "drag" },

  // gestures — the completed gesture, never the stream
  onSwipe: { kind: "gesture" },
  onSwipeLeft: { kind: "gesture" },
  onSwipeRight: { kind: "gesture" },
  onSwipeUp: { kind: "gesture" },
  onSwipeDown: { kind: "gesture" },
  onSwiped: { kind: "gesture" },
  onSwipedLeft: { kind: "gesture" },
  onSwipedRight: { kind: "gesture" },
  onSwipedUp: { kind: "gesture" },
  onSwipedDown: { kind: "gesture" },
  onPanEnd: { kind: "gesture" },
  onPinchEnd: { kind: "gesture" },
  onRotateEnd: { kind: "gesture" },
  onFling: { kind: "gesture" },

  // scroll-driven ACTIONS (not content scrolling)
  onLoadMore: { kind: "scroll-action" },
  onEndReached: { kind: "scroll-action" },
  onReachEnd: { kind: "scroll-action" },
  onRefresh: { kind: "scroll-action" },
  onPullToRefresh: { kind: "scroll-action" },

  // selection / toggle callbacks of the fleet's own and headless components
  onToggle: { kind: "selection", leaf: true },
  onCheckedChange: { kind: "selection", leaf: true },
  onPressedChange: { kind: "selection", leaf: true },
  onSelectionChange: { kind: "selection", leaf: true },
  onPick: { kind: "selection", leaf: true },
  onChoose: { kind: "selection", leaf: true },
  onTabChange: { kind: "selection", leaf: true },
  onTabClick: { kind: "selection", leaf: true },
  // …and the verbs a skin hands its host: the host's wiring is where the
  // event lives.
  onConfirm: { kind: "action", leaf: true },
  onApply: { kind: "action", leaf: true },
  onRetry: { kind: "action", leaf: true },
  onRemove: { kind: "action", leaf: true },
  onDelete: { kind: "action", leaf: true },
  onRename: { kind: "action", leaf: true },
  onCreate: { kind: "action", leaf: true },
  onSave: { kind: "action", leaf: true },
  onEdit: { kind: "action", leaf: true },
  onAdd: { kind: "action", leaf: true },
  onCopy: { kind: "action", leaf: true },
};

/**
 * Props that mean an interaction on a COMPONENT (capitalised JSX name) but
 * mean something else on a DOM element, so they are never read off a tag:
 * `<input onSelect>` is a text-selection event, not a pick.
 */
export const COMPONENT_ONLY_PROPS = {
  onSelect: { kind: "selection", leaf: true },
  onDeselect: { kind: "selection", leaf: true },
};

/**
 * Per-component props: JSX name -> prop -> kind. The key matches the full
 * dotted name (`Radio.Group`), then `<First>.*` (`Radio.*`), then the bare
 * first segment — so `Radio` covers `Radio.Group` and `Radio.Button` unless a
 * more specific row says otherwise. `onChange` appears here and NOT in
 * GLOBAL_PROPS on purpose: on an unknown component it cannot be told from a
 * text-field mirror.
 */
export const COMPONENT_PROPS = {
  // antd — selection controls
  Switch: { onChange: "selection" },
  Checkbox: { onChange: "selection" },
  Radio: { onChange: "selection" },
  Segmented: { onChange: "selection" },
  Select: { onChange: "selection", onClear: "selection" },
  TreeSelect: { onChange: "selection" },
  Cascader: { onChange: "selection" },
  Tree: { onCheck: "selection" },
  Transfer: { onChange: "selection" },
  Rate: { onChange: "selection" },
  Tabs: { onChange: "selection" },
  Collapse: { onChange: "selection" },
  Steps: { onChange: "selection" },
  Calendar: { onChange: "selection" },
  DatePicker: { onChange: "selection" },
  TimePicker: { onChange: "selection" },
  ColorPicker: { onChangeComplete: "selection" },
  // a slider streams on onChange; the committed value is the interaction
  Slider: { onChangeComplete: "selection", onAfterChange: "selection" },
  Upload: { onChange: "selection" },
  Pagination: { onChange: "selection", onShowSizeChange: "selection" },
  Table: { onChange: "selection" }, // sort / filter / page
  Tag: { onClose: "action" }, // removing a tag is an act, not a dismissal
  // antd — actions answered by a person
  Popconfirm: { onConfirm: "action", onCancel: "action" },
  Modal: { onOk: "action" },
  // text fields: only the COMMIT counts (enter / search button), never typing
  Input: { onPressEnter: "submit" },
  "Input.Search": { onSearch: "submit", onPressEnter: "submit" },
  "Input.OTP": { onFinish: "submit" },
};

/**
 * Native tags whose `onChange` is a deliberate pick rather than a keystroke.
 * `input` is decided by its (static) `type`.
 */
export const DOM_CHANGE = {
  select: true,
  input: new Set([
    "checkbox",
    "radio",
    "file",
    "date",
    "time",
    "datetime-local",
    "month",
    "week",
  ]),
};

/**
 * Hook-style gesture / dnd / scroll APIs that take handlers in an options
 * object (there is no JSX to carry data-analytics, so the only outcome is a
 * tracked() wrapper — or a described eslint-disable). Callee name -> the
 * handler property names read as interactions. A property not listed here is
 * left alone.
 */
export const HOOK_HANDLERS = {
  useDndMonitor: ["onDragStart", "onDragEnd"],
  useSwipeable: ["onSwiped", "onSwipedLeft", "onSwipedRight", "onSwipedUp", "onSwipedDown"],
  useSwipe: ["onSwipe", "onSwipeLeft", "onSwipeRight", "onSwipeUp", "onSwipeDown"],
  useDrag: ["onDragEnd", "onDragStart"],
  useDrop: ["onDrop"],
  useGesture: ["onDragEnd", "onPinchEnd", "onSwipe", "onPanEnd"],
  useLongPress: ["onLongPress"],
  usePress: ["onPress", "onLongPress"],
  useInfiniteScroll: ["onLoadMore", "onEndReached"],
  usePullToRefresh: ["onRefresh"],
};

/**
 * Hooks that bind a key to a handler positionally: callee name -> argument
 * index of the handler (`useHotkeys("mod+k", open)`).
 */
export const HOTKEY_HOOKS = { useHotkeys: 1, useHotkey: 1, useKeyboardShortcut: 1 };

/** Resolve the table row for a component name, most specific key first. */
export function componentRow(name, table = COMPONENT_PROPS) {
  if (Object.hasOwn(table, name)) return table[name];
  const first = name.split(".")[0];
  if (first !== name && Object.hasOwn(table, `${first}.*`)) return table[`${first}.*`];
  if (first !== name && Object.hasOwn(table, first)) return table[first];
  return null;
}
