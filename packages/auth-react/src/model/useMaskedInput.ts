/**
 * Binds an `<input>` to a {@link MaskSpec}. Edits announced by a cancelable
 * `beforeinput` are taken over whole; the rest, such as autofill, are recovered
 * from the `input` event. A composition is the keyboard's until it ends:
 * touching the value or the caret before that makes the browser drop it and the
 * keyboard send its text again.
 */
import { useCallback, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { addedAtOnce, applyComposition, applyMaskDiff, applyMaskOp, displayPosition, maskOpOf } from "./maskedEdit.js";
import type { MaskEdit, MaskSpec } from "./maskedEdit.js";

export interface MaskedInputBinding {
  readonly ref: (input: HTMLInputElement | null) => void;
  readonly value: string;
  readonly onChange: (event: ChangeEvent<HTMLInputElement>) => void;
}

interface Latest {
  spec: MaskSpec;
  raw: string;
  onRaw: (raw: string) => void;
}

interface Composition {
  readonly input: HTMLInputElement;
  readonly raw: string;
  readonly shown: string;
  /** The field after the latest step. */
  now: string;
  typed: boolean;
}

function commit(latest: Latest, input: HTMLInputElement, edit: MaskEdit): void {
  const shown = latest.spec.format(edit.raw);
  if (input.value !== shown) input.value = shown;
  if (input.ownerDocument.activeElement === input) {
    const caret = displayPosition(shown, edit.caret);
    input.setSelectionRange(caret, caret);
  }
  latest.raw = edit.raw;
  latest.onRaw(edit.raw);
}

export function useMaskedInput(
  spec: MaskSpec,
  raw: string,
  onRaw: (raw: string) => void
): MaskedInputBinding {
  const latest = useRef<Latest>({ spec, raw, onRaw });
  latest.current.spec = spec;
  latest.current.raw = raw;
  latest.current.onRaw = onRaw;
  const composing = useRef<Composition | null>(null);
  /** What the field holds while a composition is on. */
  const [draft, setDraft] = useState<string | null>(null);
  const detach = useRef<(() => void) | null>(null);

  const ref = useCallback((input: HTMLInputElement | null): void => {
    detach.current?.();
    detach.current = null;
    // A host may detach and attach the same input at every render: a composition
    // outlives that, and ends with its input.
    if (input === null) return;
    if (composing.current !== null && composing.current.input !== input) {
      composing.current = null;
      setDraft(null);
    }
    const onBeforeInput = (event: InputEvent): void => {
      if (composing.current !== null || !event.cancelable || input.readOnly || input.disabled) return;
      // Enter: left to the browser, which submits the form.
      if (event.inputType === "insertLineBreak" || event.inputType === "insertParagraph") return;
      const text = event.data ?? event.dataTransfer?.getData("text/plain") ?? null;
      // An insertion that does not say what it inserts is read from its result.
      if (text === null && event.inputType.startsWith("insert")) return;
      event.preventDefault();
      // Undo and redo would restore a string the mask never saw: refused.
      const op = maskOpOf(event.inputType, text);
      if (op === undefined) return;
      const now = latest.current;
      const edit = applyMaskOp(
        now.spec,
        now.raw,
        input.value,
        input.selectionStart ?? input.value.length,
        input.selectionEnd ?? input.value.length,
        op
      );
      if (edit !== null) commit(now, input, edit);
    };
    const onCompositionStart = (): void => {
      const shown = input.value;
      composing.current = { input, raw: latest.current.raw, shown, now: shown, typed: true };
    };
    const onCompositionEnd = (): void => {
      const from = composing.current;
      if (from === null) return;
      composing.current = null;
      setDraft(null);
      const now = latest.current;
      const after = input.value;
      if (after === from.shown && now.raw === from.raw) return;
      // A value the host set meanwhile wins.
      const edit =
        now.raw === from.raw
          ? applyComposition(now.spec, from.raw, from.shown, after, input.selectionStart ?? after.length, from.typed)
          : null;
      commit(now, input, edit ?? { raw: now.raw, caret: now.raw.length });
    };
    input.addEventListener("beforeinput", onBeforeInput);
    input.addEventListener("compositionstart", onCompositionStart);
    input.addEventListener("compositionend", onCompositionEnd);
    detach.current = () => {
      input.removeEventListener("beforeinput", onBeforeInput);
      input.removeEventListener("compositionstart", onCompositionStart);
      input.removeEventListener("compositionend", onCompositionEnd);
    };
  }, []);

  const display = spec.format(raw);
  return {
    ref,
    value: draft ?? display,
    onChange: (event) => {
      const input = event.target;
      const { inputType = "" } = event.nativeEvent as Partial<InputEvent>;
      const from = composing.current;
      if (from !== null) {
        // Safari takes the composed text out before putting the final one in.
        if (inputType !== "deleteCompositionText") {
          if (addedAtOnce(from.now, input.value, from.now === from.shown)) from.typed = false;
          from.now = input.value;
        }
        setDraft(input.value);
        return;
      }
      const now = latest.current;
      const edit = applyMaskDiff(now.spec, now.raw, now.spec.format(now.raw), input.value, inputType);
      commit(now, input, edit ?? { raw: now.raw, caret: now.raw.length });
    },
  };
}
