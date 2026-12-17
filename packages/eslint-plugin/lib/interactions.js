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

import { attrName, attrStringValue } from "./jsx.js";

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

// ── Shared by interaction-needs-event and interaction-through-seam ─────────


/** Static `type` of an <input>: a string, or undefined when dynamic. */
export function inputType(attributes) {
  const attr = attributes.find((a) => attrName(a) === "type");
  if (!attr) return "text"; // HTML default
  const v = attrStringValue(attr);
  return typeof v === "string" ? v.toLowerCase() : undefined;
}

/** True if `fn`'s body does nothing but stopPropagation()/preventDefault(). */
export function isDecorativeHandler(fn) {
  if (!fn || (fn.type !== "ArrowFunctionExpression" && fn.type !== "FunctionExpression")) return false;
  const isPlumbingCall = (node) =>
    node &&
    node.type === "CallExpression" &&
    node.callee.type === "MemberExpression" &&
    !node.callee.computed &&
    node.callee.property.type === "Identifier" &&
    (node.callee.property.name === "stopPropagation" || node.callee.property.name === "preventDefault");
  const body = fn.body;
  if (body.type === "CallExpression") return isPlumbingCall(body); // implicit return
  if (body.type !== "BlockStatement") return false;
  if (body.body.length === 0) return false;
  return body.body.every((s) => s.type === "ExpressionStatement" && isPlumbingCall(s.expression));
}

/**
 * Builds `classify(el, prop, attributes)` → `{ kind, legacy }` or null: whether
 * `prop` on element `el` is a counting interaction, by the tables above.
 */
export function createClassifier({ globalProps = GLOBAL_PROPS, extra = {}, ignore = new Set(), componentTable = COMPONENT_PROPS } = {}) {
  return function classify(el, prop, attributes) {
    if (ignore.has(prop)) return null;
    const capture = prop.endsWith("Capture");
    const base = capture ? prop.slice(0, -"Capture".length) : prop;
    const mark = (row) => (row ? { kind: row.kind, legacy: row.legacy === true && !capture } : null);
    if (extra[base]) return mark(extra[base]);
    const isDom = /^[a-z]/.test(el);
    const row = isDom ? null : componentRow(el, componentTable);
    // Leaf principle: a generic selection/action callback on one of the
    // repo's own components is plumbing; it counts on DOM elements and on
    // components of the explicit table.
    const leafOk = (r) => !r.leaf || isDom || row !== null;
    if (globalProps[base]) return leafOk(globalProps[base]) ? mark(globalProps[base]) : null;
    if (isDom) {
      if (base === "onChange" && el in DOM_CHANGE) {
        if (el === "select") return { kind: "selection", legacy: false };
        const type = inputType(attributes);
        return type !== undefined && DOM_CHANGE.input.has(type) ? { kind: "selection", legacy: false } : null;
      }
      return null;
    }
    if (COMPONENT_ONLY_PROPS[base]) return leafOk(COMPONENT_ONLY_PROPS[base]) ? mark(COMPONENT_ONLY_PROPS[base]) : null;
    if (row && Object.hasOwn(row, base)) return { kind: row[base], legacy: false };
    return null;
  };
}

// ── interaction-through-seam only ──────────────────────────────────────────
//
// The seam rule counts more than interaction-needs-event did: owner rule 4 is
// "everything that reacts to a user action", so the streams, typing and
// dismissals the old rule left out are counted too. Each has its seam form:
// a stream or typing goes through `ix.untracked(mark, "stream" | "typing", …)`
// or `ix.field`, a scroll container through `ix.scroll`.

/** Continuous pointer / drag / wheel streams (option `streams`, default on). */
export const STREAM_PROPS = {
  onPointerMove: "stream",
  onPointerEnter: "stream",
  onPointerLeave: "stream",
  onPointerOver: "stream",
  onPointerOut: "stream",
  onMouseMove: "stream",
  onMouseEnter: "stream",
  onMouseLeave: "stream",
  onMouseOver: "stream",
  onMouseOut: "stream",
  onTouchMove: "stream",
  onDrag: "stream",
  onDragOver: "stream",
  onDragEnter: "stream",
  onDragLeave: "stream",
  onWheel: "stream",
};

/** Text fields: their `onChange` / `onInput` is typing (`ix.field` or `ix.untracked(…, "typing")`). */
export const TEXT_FIELDS = new Set([
  "textarea",
  "Input",
  "Input.TextArea",
  "Input.Search",
  "Input.Password",
  "Input.OTP",
  "TextArea",
  "InputNumber",
  "AutoComplete",
  "Mentions",
]);

/** `<input>` types whose change is not typing. */
const NON_TEXT_INPUT = new Set([...DOM_CHANGE.input, "button", "submit", "reset", "hidden", "image", "range", "color"]);

/** True for a text field element (`<input>` of a text type included). */
export function isTextField(el, attributes) {
  if (TEXT_FIELDS.has(el)) return true;
  if (el !== "input") return false;
  const type = inputType(attributes);
  return type === undefined || !NON_TEXT_INPUT.has(type);
}

/** Dismissals, openings and picks the seam counts on allowlisted components (HANDLER_KINDS: click). */
export const SEAM_COMPONENT_PROPS = {
  Modal: { onOk: "action", onCancel: "action" },
  Drawer: { onClose: "action" },
  Dropdown: { onOpenChange: "action" },
  Popover: { onOpenChange: "action" },
  Popconfirm: { onOpenChange: "action" },
  Carousel: { afterChange: "selection" },
};

/** Props the seam counts on any element besides GLOBAL_PROPS. */
export const SEAM_GLOBAL_PROPS = {
  onSortEnd: { kind: "drag" },
  // Scroll counts on every element: a component that forwards onScroll to the
  // element that scrolls leaves the act to its caller, which is then checked.
  onScroll: { kind: "scroll" },
  onOpenChange: { kind: "action", leaf: true },
};

/**
 * Handler props inside an OBJECT a component takes (antd `menu={{ onClick }}`,
 * `rowSelection={{ onChange }}`, `pagination={{ onChange }}`,
 * `onRow={() => ({ onClick })}`): attribute -> the keys that count besides the
 * GLOBAL_PROPS ones (which count in any object prop of a component).
 */
export const OBJECT_PROP_HANDLERS = {
  menu: ["onSelect", "onDeselect"],
  rowSelection: ["onChange", "onSelect", "onSelectAll"],
  pagination: ["onChange", "onShowSizeChange"],
  expandable: ["onExpand"],
  onRow: [],
  onHeaderRow: [],
};

/**
 * Third-party hooks read by their import (`import { useDrag } from "…"`):
 * source -> imported name -> how the handlers arrive.
 *   { positional: i }    argument i is the handler
 *   { object: [keys] }   argument 0 is an options object ("on*" = every on-key)
 *   { spec: [keys] }     argument 0 is an object, or a function returning one
 *   { last: true }       the last argument is the handler (hotkeys-js)
 */
export const IMPORTED_HOOKS = {
  "@use-gesture/react": {
    useDrag: { positional: 0, kind: "gesture" },
    useMove: { positional: 0, kind: "stream" },
    useHover: { positional: 0, kind: "stream" },
    useScroll: { positional: 0, kind: "scroll" },
    useWheel: { positional: 0, kind: "stream" },
    usePinch: { positional: 0, kind: "gesture" },
    useGesture: { object: "on*", kind: "gesture" },
  },
  "react-dnd": {
    useDrag: { spec: ["end"], kind: "drag" },
    useDrop: { spec: ["drop"], kind: "drag" },
  },
  "hotkeys-js": { default: { last: true, kind: "keyboard" } },
  "react-hotkeys-hook": { useHotkeys: { positional: 1, kind: "keyboard" } },
};
