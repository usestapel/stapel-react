/** Set what the field holds without React noticing. */
export function putValue(input: HTMLInputElement, text: string): void {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, text);
}

/** Put `text` into the field as the browser would, `input` event included. */
export function enterText(input: HTMLInputElement, text: string): void {
  putValue(input, text);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}
