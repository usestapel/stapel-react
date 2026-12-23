/**
 * Drives a field the way a browser does: a cancelable `beforeinput`, and, when
 * nobody took it over, the native edit at the caret plus an `input` event.
 * `fireEvent.change` skips the caret, which is what the phone field is about.
 */
import { act, fireEvent } from "@testing-library/react";

const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");

function setNative(input: HTMLInputElement, value: string, caret: number): void {
  nativeValue?.set?.call(input, value);
  input.setSelectionRange(caret, caret);
}

function edit(input: HTMLInputElement, inputType: string, data: string | null): void {
  act(() => {
    if (document.activeElement !== input) input.focus();
    const before = new InputEvent("beforeinput", {
      bubbles: true,
      cancelable: true,
      inputType,
      data,
    });
    if (!input.dispatchEvent(before)) return;
    let start = input.selectionStart ?? 0;
    let end = input.selectionEnd ?? 0;
    if (data === null && start === end) {
      if (inputType === "deleteContentForward") end = Math.min(input.value.length, end + 1);
      else start = Math.max(0, start - 1);
      if (start === end) return;
    }
    const text = data ?? "";
    setNative(input, input.value.slice(0, start) + text + input.value.slice(end), start + text.length);
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType, data }));
  });
}

/** The field that has focus after the last keystroke, or `fallback`. */
function focused(fallback: HTMLInputElement): HTMLInputElement {
  return document.activeElement instanceof HTMLInputElement ? document.activeElement : fallback;
}

/** Type key by key; follows focus, as a code field moves it between cells. */
export function typeText(input: HTMLInputElement, text: string): void {
  act(() => input.focus());
  for (const key of text) {
    const target = focused(input);
    // A code cell selects its content on focus; the key replaces it.
    edit(target, "insertText", key);
  }
}

export function paste(input: HTMLInputElement, text: string): void {
  edit(input, "insertFromPaste", text);
}

export function backspace(input: HTMLInputElement): void {
  act(() => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
  });
  if (document.activeElement === input) edit(input, "deleteContentBackward", null);
}

export function del(input: HTMLInputElement): void {
  edit(input, "deleteContentForward", null);
}

export function selectAll(input: HTMLInputElement): void {
  act(() => {
    input.focus();
    input.setSelectionRange(0, input.value.length);
  });
}

/** Put the caret right after the `count`-th digit. */
export function caretAfterDigit(input: HTMLInputElement, count: number): void {
  let seen = 0;
  let at = 0;
  while (at < input.value.length && seen < count) {
    if (/\d/.test(input.value.charAt(at))) seen += 1;
    at += 1;
  }
  act(() => {
    input.focus();
    input.setSelectionRange(at, at);
  });
}

/** How many digits stand before the caret. */
export function digitsBeforeCaret(input: HTMLInputElement): number {
  return input.value.slice(0, input.selectionStart ?? 0).replace(/\D/g, "").length;
}

/** How a browser reports the end of a composition. */
export type Engine = "chromium" | "firefox" | "safari";

/**
 * An input method composing in whatever field has focus. As in a browser, a
 * page that writes the value, moves the caret or moves the focus meanwhile
 * makes it drop the composition; the keyboard does not know and sends its text
 * again, as a new composition or a plain insertion.
 */
export class Composer {
  private active: { input: HTMLInputElement; start: number; text: string; value: string } | null = null;

  constructor(
    private readonly field: HTMLInputElement,
    private readonly engine: Engine = "chromium"
  ) {}

  private send(input: HTMLInputElement, type: string, data: string): void {
    act(() => void input.dispatchEvent(new CompositionEvent(type, { bubbles: true, data })));
  }

  private alive(): boolean {
    const on = this.active;
    if (on === null) return false;
    const caret = on.start + on.text.length;
    if (
      document.activeElement === on.input &&
      on.input.value === on.value &&
      on.input.selectionStart === caret &&
      on.input.selectionEnd === caret
    ) {
      return true;
    }
    this.active = null;
    this.send(on.input, "compositionend", on.text);
    return false;
  }

  /** Replace the composed text; false when the page refused it. */
  private put(text: string, inputType: string, cancelable = false): boolean {
    const on = this.active;
    if (on === null) return false;
    const { input, start } = on;
    let went = true;
    act(() => {
      went = input.dispatchEvent(
        new InputEvent("beforeinput", { bubbles: true, cancelable, inputType, data: text, isComposing: true })
      );
      if (!went) return;
      const value = input.value.slice(0, start) + text + input.value.slice(input.selectionEnd ?? start + on.text.length);
      setNative(input, value, start + text.length);
      on.text = text;
      on.value = value;
      input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType, data: text, isComposing: true }));
    });
    return went;
  }

  /** The composed text becomes `text`. */
  update(text: string): this {
    if (!this.alive()) {
      const input = focused(this.field);
      if (document.activeElement !== input) act(() => input.focus());
      act(() => {
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Process", keyCode: 229, bubbles: true }));
      });
      this.send(input, "compositionstart", "");
      this.active = { input, start: input.selectionStart ?? 0, text: "", value: input.value };
    }
    const input = this.active?.input;
    if (input !== undefined) this.send(input, "compositionupdate", text);
    this.put(text, "insertCompositionText");
    return this;
  }

  private end(): void {
    const on = this.active;
    this.active = null;
    if (on === null) return;
    this.send(on.input, "compositionend", on.text);
    if (this.engine === "firefox") {
      act(() => {
        on.input.dispatchEvent(
          new InputEvent("input", { bubbles: true, inputType: "insertCompositionText", data: on.text })
        );
      });
    }
  }

  commit(text: string): this {
    if (!this.alive()) {
      edit(focused(this.field), "insertText", text);
      return this;
    }
    if (this.engine === "safari") {
      this.put("", "deleteCompositionText");
      this.put(text, "insertFromComposition", true);
    } else {
      this.put(text, "insertCompositionText");
    }
    this.end();
    return this;
  }

  /** Give up: nothing stays of the composed text. */
  cancel(): this {
    if (this.alive()) this.put("", this.engine === "safari" ? "deleteCompositionText" : "insertCompositionText");
    this.end();
    return this;
  }

  /** The field loses focus: the browser keeps what is composed. */
  blur(): this {
    const input = this.active?.input ?? this.field;
    this.alive();
    this.end();
    act(() => input.blur());
    return this;
  }
}

/** Each character composed and committed on its own. */
export function composeEach(input: HTMLInputElement, text: string, engine?: Engine): void {
  const keyboard = new Composer(input, engine);
  for (const key of text) keyboard.update(key).commit(key);
}

/** One composition growing key by key, committed at the end. */
export function composeWhole(input: HTMLInputElement, text: string, engine?: Engine, committed = text): void {
  const keyboard = new Composer(input, engine);
  const keys = [...text];
  keys.forEach((_, index) => keyboard.update(keys.slice(0, index + 1).join("")));
  keyboard.commit(committed);
}

/** Replace the value of an email or a phone field. */
export function enterValue(input: HTMLInputElement, text: string): void {
  if (input.inputMode !== "tel") {
    fireEvent.change(input, { target: { value: text } });
    return;
  }
  selectAll(input);
  typeText(input, text);
}
