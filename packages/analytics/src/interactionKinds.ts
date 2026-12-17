import type { InteractionKind } from "@stapel/core";

/**
 * Handler prop name → the interaction kind `ix(…)` records for it. Data, not
 * branches: `@stapel/eslint-plugin` reads the same vocabulary. A handler name
 * not listed falls back by {@link interactionKindOf}.
 */
export const HANDLER_KINDS: Readonly<Record<string, InteractionKind>> = {
  onClick: "click",
  onDoubleClick: "click",
  onAuxClick: "click",
  onMouseDown: "click",
  onMouseUp: "click",
  onPointerDown: "click",
  onPointerUp: "click",
  onTouchStart: "click",
  onTouchEnd: "click",
  onPress: "click",
  onPressEnd: "click",
  onTap: "click",
  onDoubleTap: "click",
  onOk: "click",
  onConfirm: "click",
  onCancel: "click",
  onClose: "click",
  onRetry: "click",
  onRemove: "click",
  onDelete: "click",
  onCreate: "click",
  onAdd: "click",
  onCopy: "click",
  onLongPress: "long_press",
  onContextMenu: "long_press",
  onToggle: "toggle",
  onCheckedChange: "toggle",
  onPressedChange: "toggle",
  onChange: "select",
  onSelect: "select",
  onDeselect: "select",
  onSelectionChange: "select",
  onPick: "select",
  onChoose: "select",
  onCheck: "select",
  onClear: "select",
  onTabChange: "select",
  onTabClick: "select",
  onChangeComplete: "select",
  onAfterChange: "select",
  onShowSizeChange: "select",
  onSubmit: "submit",
  onFinish: "submit",
  onReset: "submit",
  onPressEnter: "submit",
  onSearch: "submit",
  onApply: "submit",
  onSave: "submit",
  onBlur: "edit",
  onEdit: "edit",
  onRename: "edit",
  onDragStart: "drag",
  onDragEnd: "drag",
  onDrop: "drag",
  onReorder: "drag",
  onSwipe: "swipe",
  onSwipeLeft: "swipe",
  onSwipeRight: "swipe",
  onSwipeUp: "swipe",
  onSwipeDown: "swipe",
  onSwiped: "swipe",
  onSwipedLeft: "swipe",
  onSwipedRight: "swipe",
  onSwipedUp: "swipe",
  onSwipedDown: "swipe",
  onFling: "swipe",
  onPanEnd: "swipe",
  onPinchEnd: "swipe",
  onRotateEnd: "swipe",
  onScroll: "scroll",
  onLoadMore: "scroll",
  onEndReached: "scroll",
  onReachEnd: "scroll",
  onRefresh: "refresh",
  onPullToRefresh: "refresh",
  onKeyDown: "key",
  onKeyUp: "key",
  onKeyPress: "key",
};

/** The kind for a handler name: the table, then a name pattern, then `click`. */
export function interactionKindOf(handlerName: string): InteractionKind {
  const known = HANDLER_KINDS[handlerName];
  if (known !== undefined) return known;
  if (/Swipe|Fling|Pinch|Pan/.test(handlerName)) return "swipe";
  if (/Drag|Drop/.test(handlerName)) return "drag";
  if (/Key/.test(handlerName)) return "key";
  if (/Refresh/.test(handlerName)) return "refresh";
  if (/LongPress/.test(handlerName)) return "long_press";
  return "click";
}
