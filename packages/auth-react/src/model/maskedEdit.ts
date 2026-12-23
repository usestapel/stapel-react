/**
 * Editing a formatted field without losing the caret.
 *
 * Every edit is "replace the selected range" or "delete next to the caret",
 * applied to the raw digits under the real selection; the field is then
 * redrawn and the caret put back after the same digit. Reformatting whatever
 * string the browser left cannot do that: it loses the caret on an edit in the
 * middle, and Backspace over a separator deletes nothing.
 *
 * Pure: no DOM, no React, no phone rules.
 */

export interface MaskEdit {
  readonly raw: string;
  /** Raw digits before the caret. */
  readonly caret: number;
}

export interface MaskInsertion {
  readonly raw: string;
  /** The raw range being replaced. */
  readonly start: number;
  readonly end: number;
  readonly text: string;
  /** Typed, as opposed to pasted or autofilled: see {@link isTyping}. */
  readonly typed: boolean;
  /** The selection covers everything the field shows. */
  readonly whole: boolean;
}

export interface MaskSpec {
  format(raw: string): string;
  /** `null` ignores the edit: value and caret stay. */
  insert(insertion: MaskInsertion): MaskEdit | null;
  /** The raw value after the whole field is cleared at once. */
  cleared(): string;
}

export type MaskOp =
  | { readonly kind: "insert"; readonly text: string; readonly typed: boolean }
  | {
      readonly kind: "delete";
      readonly direction: "backward" | "forward";
      readonly unit: "char" | "word" | "line";
    };

const isDigit = (char: string): boolean => char >= "0" && char <= "9" && char.length === 1;

/** Raw digits before display position `position`. */
export function rawIndex(display: string, position: number): number {
  let count = 0;
  for (let i = 0; i < Math.min(position, display.length); i += 1) {
    if (isDigit(display.charAt(i))) count += 1;
  }
  return count;
}

/** Display position after the `caret`-th digit, past a separator when more digits follow. */
export function displayPosition(display: string, caret: number): number {
  const total = rawIndex(display, display.length);
  if (caret >= total) return display.length;
  let at = 0;
  for (let seen = 0; seen < caret; at += 1) {
    if (isDigit(display.charAt(at))) seen += 1;
  }
  while (at < display.length && !isDigit(display.charAt(at))) at += 1;
  return at;
}

function wordEdge(display: string, from: number, step: 1 | -1): number {
  const next = (at: number): string => display.charAt(step === 1 ? at : at - 1);
  let at = from;
  while (next(at) !== "" && !isDigit(next(at))) at += step;
  while (isDigit(next(at))) at += step;
  return at;
}

/** Apply one edit to `raw`, shown as `display`, over the display selection. */
export function applyMaskOp(
  spec: MaskSpec,
  raw: string,
  display: string,
  selectionStart: number,
  selectionEnd: number,
  op: MaskOp
): MaskEdit | null {
  const from = Math.min(selectionStart, selectionEnd);
  const to = Math.max(selectionStart, selectionEnd);
  const whole = from === 0 && to === display.length && to > 0;
  let start = rawIndex(display, from);
  let end = rawIndex(display, to);
  if (op.kind === "insert") {
    return spec.insert({ raw, start, end, text: op.text, typed: op.typed, whole });
  }
  if (start === end && !whole) {
    if (op.direction === "backward") {
      if (op.unit === "line") start = 0;
      else if (op.unit === "word") start = rawIndex(display, Math.max(0, wordEdge(display, from, -1)));
      else start = Math.max(0, start - 1);
    } else if (op.unit === "line") end = raw.length;
    else if (op.unit === "word") end = rawIndex(display, wordEdge(display, to, 1));
    else end = Math.min(raw.length, end + 1);
    if (start === end) return null;
  }
  const next = raw.slice(0, start) + raw.slice(end);
  if (next === "" && (whole || op.unit === "line")) {
    const cleared = spec.cleared();
    return { raw: cleared, caret: cleared.length };
  }
  return { raw: next, caret: start };
}

/** Edits that put in a text from elsewhere, however short. */
const INSERTED: ReadonlySet<string> = new Set(["insertFromPaste", "insertFromDrop", "insertReplacementText"]);

/**
 * One character in one event is typing. Several at once were pasted, autofilled,
 * dictated or picked from the keyboard's suggestions. A composition, which is
 * one edit made of many events, is judged by {@link addedAtOnce}.
 */
function isTyping(inputType: string, text: string): boolean {
  return !INSERTED.has(inputType) && [...text].length === 1;
}

/** `InputEvent.inputType` as an edit; `undefined` for one a mask must refuse. */
export function maskOpOf(inputType: string, text: string | null): MaskOp | undefined {
  if (inputType.startsWith("insert")) {
    return text === null ? undefined : { kind: "insert", text, typed: isTyping(inputType, text) };
  }
  if (!inputType.startsWith("delete")) return undefined;
  const unit = inputType.includes("Word") ? "word" : inputType.includes("Line") ? "line" : "char";
  return {
    kind: "delete",
    direction: inputType.endsWith("Backward") ? "backward" : "forward",
    unit,
  };
}

/**
 * The same edit recovered from its result, for changes that arrive with no
 * cancelable `beforeinput`, such as browser autofill.
 */
export function applyMaskDiff(
  spec: MaskSpec,
  raw: string,
  before: string,
  after: string,
  inputType: string
): MaskEdit | null {
  if (inputType === "" || inputType === "insertReplacementText") {
    const op: MaskOp =
      after === ""
        ? { kind: "delete", direction: "backward", unit: "line" }
        : { kind: "insert", text: after, typed: false };
    return applyMaskOp(spec, raw, before, 0, before.length, op);
  }
  if (after === before) return null;
  const { head, until, inserted } = changeOf(before, after);
  if (inserted !== "") {
    return applyMaskOp(spec, raw, before, head, until, {
      kind: "insert",
      text: inserted,
      typed: isTyping(inputType, inserted),
    });
  }
  return removeRange(spec, raw, before, head, until, inputType.endsWith("Forward") ? "forward" : "backward");
}

/** `before[head, until)` was replaced by `inserted`. */
interface Change {
  readonly head: number;
  readonly until: number;
  readonly inserted: string;
}

/** With the caret known, the change ends there: equal digits around it say nothing. */
function changeOf(before: string, after: string, caret?: number): Change {
  let tail = 0;
  if (caret !== undefined && before.endsWith(after.slice(caret))) tail = after.length - caret;
  else caret = undefined;
  let head = 0;
  const most = Math.min(before.length, after.length) - tail;
  while (head < most && before[head] === after[head]) head += 1;
  if (caret === undefined) {
    while (tail < most - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  }
  return { head, until: before.length - tail, inserted: after.slice(head, after.length - tail) };
}

/**
 * One step of a composition put in several characters: a suggestion, not a key.
 * A step after the first may instead rewrite what is composed, in another
 * script say, which adds nothing.
 */
export function addedAtOnce(before: string, after: string, first: boolean): boolean {
  const { head, until, inserted } = changeOf(before, after);
  return [...inserted].length - (first ? 0 : [...before.slice(head, until)].length) > 1;
}

/**
 * A finished composition as one edit; `caret` is where it left the caret in
 * `after`. A `typed` one is replayed key by key, so it ends as the same keys
 * would without it.
 */
export function applyComposition(
  spec: MaskSpec,
  raw: string,
  before: string,
  after: string,
  caret: number,
  typed: boolean
): MaskEdit | null {
  if (after === before) return null;
  const { head, until, inserted } = changeOf(before, after, caret);
  if (inserted === "") return removeRange(spec, raw, before, head, until, "backward");
  let edit: MaskEdit | null = null;
  let shown = before;
  let from = head;
  let to = until;
  for (const text of typed ? inserted : [inserted]) {
    const next = applyMaskOp(spec, edit?.raw ?? raw, shown, from, to, { kind: "insert", text, typed });
    if (next === null) continue;
    edit = next;
    shown = spec.format(next.raw);
    from = to = displayPosition(shown, next.caret);
  }
  return edit;
}

function removeRange(
  spec: MaskSpec,
  raw: string,
  before: string,
  head: number,
  until: number,
  direction: "backward" | "forward"
): MaskEdit | null {
  const op: MaskOp = { kind: "delete", direction, unit: "char" };
  if (rawIndex(before, head) === rawIndex(before, until)) {
    // Only separators went: take the digit beside them, as the key meant.
    const caret = direction === "backward" ? until : head;
    return applyMaskOp(spec, raw, before, caret, caret, op);
  }
  return applyMaskOp(spec, raw, before, head, until, op);
}
