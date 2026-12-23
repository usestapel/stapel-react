/**
 * antd's `Input.OTP` as this skin's code field.
 *
 * Size: a cell is a fixed 44x48 (the phone control height by a step taller) at
 * every width, so it is a touch target on a phone and does not stretch on a
 * desktop. What gives in a narrow container is the gap, then the row: the cells
 * break into two equal rows. The switch reads the field's own width, not the
 * viewport's.
 *
 * Entry, on top of what antd does (advance, Backspace to the previous cell):
 * a paste or an SMS autofill holding the whole code fills every cell whichever
 * cell it lands in, and only digits, of any script, are accepted. Both are handed to antd as
 * input into one of its cells, so its own state stays the only one.
 *
 * A composition stays in the cell it began in, unseen by antd, and is handed
 * over once, when it ends: antd would move the focus at its first character,
 * which ends it early and makes the keyboard send its text again.
 */
import { Input } from "antd";
import { controls, fontSize, spacing } from "@stapel/tokens";
import type {
  ComponentProps,
  CSSProperties,
  ElementRef,
  ForwardRefExoticComponent,
  RefAttributes,
} from "react";
import { forwardRef, useEffect, useRef } from "react";
import { asciiDigits } from "../model/asciiDigits.js";
import { enterText, putValue } from "./enterText.js";

type OtpProps = ComponentProps<typeof Input.OTP> & {
  /** Names the group: which code is asked for depends on the screen. */
  readonly "aria-label": string;
};
type OtpRef = ElementRef<typeof Input.OTP>;

const CELL_WIDTH = controls["height-phone"];

const CELL: CSSProperties = {
  width: CELL_WIDTH,
  height: spacing[7],
  fontSize: fontSize.xl.fontSize,
  paddingInline: 0,
  textAlign: "center",
};

const FRAME: CSSProperties = { containerType: "inline-size", width: "100%" };

const FIELD = "stapel-auth-otp";

const rowWidth = (cells: number, gap: number): number => cells * CELL_WIDTH + (cells - 1) * gap;

function fieldCss(length: number): string {
  const field = `.${FIELD} .${FIELD}-${String(length)}`;
  const roomy = spacing[2];
  const tight = spacing[1];
  return `
.${FIELD} { display: flex; justify-content: center; }
${field} { flex-wrap: wrap; justify-content: center; gap: ${String(roomy)}px; }
@container (max-width: ${String(rowWidth(length, roomy) - 0.02)}px) {
  ${field} { gap: ${String(tight)}px; }
}
@container (max-width: ${String(rowWidth(length, tight) - 0.02)}px) {
  ${field} { max-width: ${String(rowWidth(Math.ceil(length / 2), tight))}px; }
}
`;
}

const digitsOnly = (text: string): string => asciiDigits(text).replace(/\D/g, "");

/** How the text of a composition reaches the field, and never any other text. */
const COMPOSED: ReadonlySet<string> = new Set(["insertCompositionText", "insertFromComposition"]);

function takeOverEntry(frame: HTMLElement, length: number): () => void {
  let entering = false;
  let composing: { readonly cell: HTMLInputElement; readonly before: string } | null = null;
  const spread = (target: HTMLInputElement, digits: string): void => {
    const first = frame.querySelector("input");
    const whole = digits.length >= length && first !== null;
    entering = true;
    try {
      // antd spreads several digits from the cell they are entered into.
      enterText(whole ? first : target, whole ? digits.slice(0, length) : digits);
    } finally {
      entering = false;
    }
    if (whole || digits.length < 2) return;
    // antd moves on before the cells are redrawn, and stops at one still empty.
    const cells = [...frame.querySelectorAll("input")];
    cells[Math.min(cells.indexOf(target) + digits.length, length - 1)]?.focus();
  };
  const onBeforeInput = (event: InputEvent): void => {
    if (composing !== null) return;
    const text = event.data ?? event.dataTransfer?.getData("text/plain") ?? null;
    if (text === null || !event.cancelable || !(event.target instanceof HTMLInputElement)) return;
    const digits = digitsOnly(text);
    if (text.length === 1 && digits === text) return;
    event.preventDefault();
    if (digits !== "") spread(event.target, digits);
  };
  // Autofill announces nothing beforehand: caught by its result.
  const onInput = (event: Event): void => {
    if (entering || !(event.target instanceof HTMLInputElement)) return;
    // Firefox repeats the composed text once more after the composition.
    if (composing !== null || COMPOSED.has((event as Partial<InputEvent>).inputType ?? "")) {
      event.stopPropagation();
      return;
    }
    const { value } = event.target;
    const digits = digitsOnly(value);
    const foreign = asciiDigits(value) !== value;
    if (!foreign && (digits.length < length || length === 1)) return;
    event.stopPropagation();
    spread(event.target, digits);
  };
  const onCompositionStart = ({ target }: Event): void => {
    if (!(target instanceof HTMLInputElement)) return;
    composing = { cell: target, before: target.value };
    // antd selects the cell a frame after focus or a key, which would end it.
    target.select = () => undefined;
  };
  const release = (): typeof composing => {
    const ended = composing;
    composing = null;
    if (ended !== null) Reflect.deleteProperty(ended.cell, "select");
    return ended;
  };
  const onCompositionEnd = (): void => {
    const ended = release();
    if (ended === null || ended.cell.value === ended.before) return;
    const { cell, before } = ended;
    const digits = digitsOnly(cell.value);
    const emptied = cell.value === "";
    putValue(cell, before);
    if (digits !== "" || emptied) spread(cell, digits);
    // As antd does after a key, so that the next digit replaces this one.
    requestAnimationFrame(() => {
      if (composing === null && cell.ownerDocument.activeElement === cell) cell.select();
    });
  };
  // Arrows and Backspace belong to the composition too.
  const onKeyDown = (event: Event): void => {
    if (composing !== null) event.stopPropagation();
  };
  frame.addEventListener("compositionstart", onCompositionStart);
  frame.addEventListener("compositionend", onCompositionEnd);
  frame.addEventListener("keydown", onKeyDown);
  frame.addEventListener("beforeinput", onBeforeInput);
  frame.addEventListener("input", onInput);
  return () => {
    release();
    frame.removeEventListener("compositionstart", onCompositionStart);
    frame.removeEventListener("compositionend", onCompositionEnd);
    frame.removeEventListener("keydown", onKeyDown);
    frame.removeEventListener("beforeinput", onBeforeInput);
    frame.removeEventListener("input", onInput);
  };
}

export const OtpField: ForwardRefExoticComponent<
  OtpProps & RefAttributes<OtpRef>
> = forwardRef<OtpRef, OtpProps>(function OtpField(
  { styles, className, length = 6, ...rest },
  ref
) {
  const frame = useRef<HTMLDivElement>(null);
  useEffect(
    () => (frame.current === null ? undefined : takeOverEntry(frame.current, length)),
    [length]
  );
  // antd v6 accepts either an object of slot styles or a function of the
  // props. A caller that passed the function form has taken full control
  // of the slots, so we hand it through untouched rather than pretending
  // to merge into something we cannot read.
  const merged =
    typeof styles === "function" ? styles : { ...styles, input: { ...CELL, ...styles?.input } };
  const sized = `${FIELD}-${String(length)}`;

  return (
    <div ref={frame} style={FRAME}>
      <style href={sized} precedence="default">
        {fieldCss(length)}
      </style>
      <div className={FIELD}>
        <Input.OTP
          inputMode="numeric"
          autoComplete="one-time-code"
          {...rest}
          ref={ref}
          length={length}
          className={className === undefined ? sized : `${sized} ${className}`}
          styles={merged}
        />
      </div>
    </div>
  );
});
