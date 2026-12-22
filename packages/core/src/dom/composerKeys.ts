/**
 * THE COMPOSER KEYMAP — what Enter does in a chat-like message box.
 *
 * With a hardware keyboard, Enter sends; Ctrl+Enter, ⌘+Enter and Shift+Enter
 * insert a line break at the caret (replacing the selection, within the
 * field's `maxLength`, the caret after the break). Alt+Enter is left to the
 * browser. An Enter that belongs to an IME composition never sends. On a
 * touch-only device with the on-screen keyboard up, Enter is that keyboard's
 * own new line and the send button sends.
 *
 * The rule is decided here once so every composer in the fleet (the chat
 * thread, a task's comments, any host box that wants the same contract)
 * agrees on it. The caller still refuses an empty or whitespace-only draft:
 * a "send" action says the key asked for a send, not that there is something
 * to send.
 *
 * ```tsx
 * <textarea
 *   value={draft}
 *   onChange={(e) => setDraft(e.target.value)}
 *   onKeyDown={(e) => handleComposerKeyDown(e, { onSend: send, onChange: setDraft })}
 * />
 * ```
 *
 * Known limit of the touch signal: the on-screen keyboard is detected by the
 * visual viewport shrinking below the layout viewport. A browser that resizes
 * the LAYOUT viewport for the keyboard (`interactive-widget=resizes-content`,
 * older Android Chrome) shrinks both, the difference stays near zero, and a
 * plain Enter sends there as it would with a hardware keyboard.
 */

export type ComposerKeyAction =
  /** Send the draft (the caller still refuses an empty one). */
  | "send"
  /** Insert a line break at the caret: the browser inserts nothing for Ctrl/⌘+Enter, so the composer does it for all three modifiers. */
  | "newline"
  /** Leave the key to the browser. */
  | "native";

/**
 * The parts of a keydown the keymap reads. A DOM `KeyboardEvent` and a React
 * `KeyboardEvent` both satisfy it: React carries `isComposing` on
 * `nativeEvent` only, so either place is read.
 */
export interface ComposerKey {
  readonly key: string;
  readonly shiftKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly isComposing?: boolean;
  /** Safari ends a composition with an Enter whose `isComposing` is false and whose keyCode is 229. */
  readonly keyCode?: number;
  readonly nativeEvent?: { readonly isComposing?: boolean; readonly keyCode?: number };
}

/** What `enterSends` reads from the window; a stub in tests. */
export type ComposerView = Pick<Window, "matchMedia" | "innerHeight" | "visualViewport">;

const IME_KEY_CODE = 229;

/** How far the visual viewport may fall short of the layout viewport before it is an on-screen keyboard. */
export const SOFT_KEYBOARD_THRESHOLD_PX = 150;

/** Whether this keydown belongs to an IME composition. */
export function isImeKey(event: ComposerKey): boolean {
  if (event.isComposing === true || event.nativeEvent?.isComposing === true) return true;
  return event.keyCode === IME_KEY_CODE || event.nativeEvent?.keyCode === IME_KEY_CODE;
}

/** The keymap. `enterSends` is the touch decision — pass `enterSends()` read at keydown time. */
export function composerKeyAction(event: ComposerKey, enterSends: boolean): ComposerKeyAction {
  if (event.key !== "Enter") return "native";
  if (isImeKey(event)) return "native";
  if (event.altKey) return "native";
  if (event.shiftKey || event.ctrlKey || event.metaKey) return "newline";
  return enterSends ? "send" : "native";
}

function defaultView(): ComposerView | undefined {
  return typeof window === "undefined" ? undefined : window;
}

/**
 * Whether a plain Enter sends here and now. It does not only on a touch-only
 * device — a coarse primary pointer, no fine pointer and no hover anywhere —
 * while the on-screen keyboard is up. A tablet typed on with a hardware
 * keyboard shows no on-screen keyboard, so Enter sends there; a touch-only
 * device with no `visualViewport` to ask is assumed to be typing on screen.
 */
export function enterSends(view: ComposerView | undefined = defaultView()): boolean {
  if (view === undefined || typeof view.matchMedia !== "function") return true;
  const touchOnly =
    view.matchMedia("(pointer: coarse)").matches &&
    !view.matchMedia("(any-pointer: fine)").matches &&
    !view.matchMedia("(any-hover: hover)").matches;
  if (!touchOnly) return true;
  const viewport = view.visualViewport;
  if (viewport === null || viewport === undefined) return false;
  return view.innerHeight - viewport.height <= SOFT_KEYBOARD_THRESHOLD_PX;
}

/** A draft with a line break in place of `[start, end)`. */
export interface BrokenLine {
  readonly value: string;
  /** Where the caret goes: right after the break. */
  readonly caret: number;
}

/** The draft with a line break in place of the selection; `null` when it would pass `maxLength`. */
export function breakLine(
  value: string,
  start: number,
  end: number,
  maxLength?: number
): BrokenLine | null {
  const from = Math.max(0, Math.min(start, end, value.length));
  const to = Math.min(value.length, Math.max(start, end, from));
  const next = `${value.slice(0, from)}\n${value.slice(to)}`;
  if (maxLength !== undefined && maxLength >= 0 && next.length > maxLength) return null;
  return { value: next, caret: from + 1 };
}

/** The text field a composer types into (`HTMLTextAreaElement` fits). */
export interface ComposerField {
  value: string;
  readonly selectionStart: number | null;
  readonly selectionEnd: number | null;
  /** `-1` when the field has none, as the DOM reports it. */
  readonly maxLength?: number;
  setSelectionRange(start: number, end: number): void;
}

export interface ComposerKeyDownEvent extends ComposerKey {
  readonly currentTarget: ComposerField;
  preventDefault(): void;
}

export interface ComposerKeyOptions {
  /** Called on a sending Enter. Refusing an empty or whitespace-only draft is the caller's job. */
  readonly onSend: () => void;
  /** Called with the draft after a line break was inserted (a controlled field's setter). */
  readonly onChange: (value: string) => void;
  /** Overrides the field's own `maxLength`. */
  readonly maxLength?: number;
  /** The window `enterSends` reads; the real one by default. */
  readonly view?: ComposerView;
}

/**
 * The keymap applied to a textarea keydown: sends, inserts the line break, or
 * does nothing and leaves the key to the browser. Returns what it did.
 *
 * The break is written to the field before `onChange` runs, so a controlled
 * field re-renders with the value it already shows and the caret stays right
 * after the break instead of jumping to the end.
 */
export function handleComposerKeyDown(
  event: ComposerKeyDownEvent,
  options: ComposerKeyOptions
): ComposerKeyAction {
  const action = composerKeyAction(event, enterSends(options.view));
  if (action === "native") return action;
  event.preventDefault();
  if (action === "send") {
    options.onSend();
    return action;
  }
  const field = event.currentTarget;
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? start;
  const broken = breakLine(field.value, start, end, options.maxLength ?? field.maxLength);
  if (broken === null) return action;
  field.value = broken.value;
  field.setSelectionRange(broken.caret, broken.caret);
  options.onChange(broken.value);
  return action;
}
