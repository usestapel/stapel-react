/**
 * The code field: a row of antd `Input`s, one digit each, that act as one input.
 *
 * The row is this skin's own and uses only what `Input` documents. antd's
 * `Input.OTP` names, focuses and fills its cells differently from one minor
 * version to the next and offers no way to see a paste, an autofill or a
 * composition, all of which decide what is sent.
 *
 * Size: a cell is a fixed 44x48 (the phone control height by a step taller) at
 * every width, so it is a touch target on a phone and does not stretch on a
 * desktop. What gives in a narrow container is the gap, then the row: the cells
 * break into two equal rows. The switch reads the field's own width, not the
 * viewport's.
 *
 * Entry: MODULE.md, "One-time code". A composition stays in the cell it began
 * in until it ends: moving the focus or the value earlier ends it early and
 * makes the keyboard send its text again.
 */
import { Input } from "antd";
import type { InputProps, InputRef } from "antd";
import { useT } from "@stapel/core";
import { controls, fontSize, spacing } from "@stapel/tokens";
import type {
  CompositionEvent,
  CSSProperties,
  FormEvent,
  ForwardRefExoticComponent,
  KeyboardEvent,
  RefAttributes,
} from "react";
import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import { asciiDigits } from "../model/asciiDigits.js";

export interface OtpFieldProps {
  /** Names the group: which code is asked for depends on the screen. */
  readonly "aria-label": string;
  readonly length?: number;
  /** The whole code. Setting another value replaces what is in the cells. */
  readonly value?: string;
  /** Called with the whole code each time its last missing digit is entered. */
  readonly onChange?: (code: string) => void;
  readonly autoFocus?: boolean;
  readonly disabled?: boolean;
  readonly status?: InputProps["status"];
  /** The next three come from `Form.Item`. */
  readonly id?: string;
  readonly "aria-describedby"?: string;
  readonly "aria-invalid"?: InputProps["aria-invalid"];
}

export interface OtpFieldRef {
  /** Focus the first cell. */
  readonly focus: () => void;
}

const CELL_WIDTH = controls["height-phone"];

const CELL: CSSProperties = {
  width: CELL_WIDTH,
  height: spacing[7],
  fontSize: fontSize.xl.fontSize,
  paddingInline: 0,
  textAlign: "center",
};

const FRAME: CSSProperties = {
  containerType: "inline-size",
  width: "100%",
  display: "flex",
  justifyContent: "center",
};

const rowWidth = (cells: number, gap: number): number => cells * CELL_WIDTH + (cells - 1) * gap;

function rowCss(row: string, length: number): string {
  const roomy = spacing[2];
  const tight = spacing[1];
  return `
.${row} { display: flex; flex-wrap: wrap; justify-content: center; gap: ${String(roomy)}px; }
@container (max-width: ${String(rowWidth(length, roomy) - 0.02)}px) {
  .${row} { gap: ${String(tight)}px; }
}
@container (max-width: ${String(rowWidth(length, tight) - 0.02)}px) {
  .${row} { max-width: ${String(rowWidth(Math.ceil(length / 2), tight))}px; }
}
`;
}

/** How the text of a composition reaches the field, and never any other text. */
const COMPOSED = /^insert(CompositionText|FromComposition)$/;

const cellsOf = (code: string, length: number): string[] =>
  Array.from({ length }, (_, index) => code.charAt(index));

/** The cell the next digit goes to. */
function nextCell(cells: readonly string[]): number {
  const empty = cells.indexOf("");
  return empty === -1 ? cells.length - 1 : empty;
}

export const OtpField: ForwardRefExoticComponent<
  OtpFieldProps & RefAttributes<OtpFieldRef>
> = forwardRef<OtpFieldRef, OtpFieldProps>(function OtpField(
  {
    "aria-label": label,
    "aria-describedby": describedBy,
    "aria-invalid": invalid,
    length = 6,
    value = "",
    onChange,
    autoFocus,
    disabled = false,
    status,
    id,
  },
  ref
) {
  const t = useT();
  const inputs = useRef<(InputRef | null)[]>([]);
  const [cells, setCells] = useState(() => cellsOf(value, length));
  const [given, setGiven] = useState(value);
  const [draft, setDraft] = useState<{ readonly index: number; readonly text: string } | null>(null);
  /** The cell focused last: the field's one stop for Tab, which leaves it from any cell. */
  const [stop, setStop] = useState(0);
  const composing = useRef(false);
  let shown = cells;
  if (value !== given || cells.length !== length) {
    shown = cellsOf(value !== given ? value : cells.join(""), length);
    setGiven(value);
    setCells(shown);
  }
  // Several events may come before the next render.
  const latest = useRef(shown);
  latest.current = shown;

  const focus = (index: number): void => inputs.current[index]?.focus();
  useImperativeHandle(ref, () => ({ focus: () => focus(0) }), []);

  const update = (next: string[]): void => {
    const before = latest.current.join("");
    const code = next.join("");
    latest.current = next;
    setCells(next);
    if (code.length === length && code !== before) onChange?.(code);
  };
  const clear = (index: number): void =>
    update(latest.current.map((digit, at) => (at === index ? "" : digit)));
  /** The cell now holds `text`; `inserted` is what was put into it, where known. */
  const enter = (index: number, text: string, inserted?: string | null): void => {
    if (text === "") {
      clear(index);
      return;
    }
    const digits = asciiDigits(inserted || text).replace(/\D/g, "");
    if (digits === "") return;
    // A whole code fills every cell whichever one it lands in.
    const from = digits.length >= length ? 0 : index;
    update(latest.current.map((digit, at) => digits.charAt(at - from) || digit));
    focus(Math.min(from + digits.length, length - 1));
  };

  const onInput = (index: number, event: FormEvent<HTMLInputElement>): void => {
    const text = event.currentTarget.value;
    if (composing.current) {
      setDraft({ index, text });
      return;
    }
    const { data, inputType = "" } = event.nativeEvent as Partial<InputEvent>;
    // Firefox repeats the composed text once more after the composition.
    if (COMPOSED.test(inputType)) return;
    enter(index, text, inputType.startsWith("insert") ? data : null);
  };
  const onCompositionEnd = (index: number, event: CompositionEvent<HTMLInputElement>): void => {
    if (!composing.current) return;
    composing.current = false;
    setDraft(null);
    const text = event.currentTarget.value;
    // The digit already there may be composed again; a cancelled composition has no data.
    if (event.data || text !== latest.current[index]) enter(index, text, event.data);
  };
  const onKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>): void => {
    // Arrows and Backspace belong to a composition while it is on.
    if (composing.current || event.nativeEvent.isComposing) return;
    const { key } = event;
    if (key === "ArrowLeft") focus(index - 1);
    else if (key === "ArrowRight") focus(index + 1);
    else if (key === "Backspace") {
      // Wherever the caret is: WebKit drops the selection of a clicked cell.
      const filled = latest.current[index] === "" ? index - 1 : index;
      clear(filled);
      focus(filled);
    } else if (key !== "z" || !(event.ctrlKey || event.metaKey)) return;
    // Undo (z) would restore a value the cells never held.
    event.preventDefault();
  };

  const positions = shown.map((_, index) => index);
  const row = `stapel-auth-otp-${String(length)}`;
  return (
    <div style={FRAME}>
      <style href={row} precedence="default">
        {rowCss(row, length)}
      </style>
      <div role="group" aria-label={label} dir="ltr" className={row}>
        {positions.map((index) => (
          <Input
            key={index}
            ref={(input) => {
              inputs.current[index] = input;
            }}
            id={index === 0 ? id : undefined}
            {...(status === undefined ? {} : { status })}
            aria-label={t(AUTH_I18N_KEYS.otpCell, { index: index + 1, total: length })}
            aria-describedby={describedBy}
            aria-invalid={invalid}
            data-analytics="none"
            data-analytics-reason="code-entry"
            inputMode="numeric"
            autoComplete="one-time-code"
            tabIndex={index === Math.min(stop, length - 1) ? 0 : -1}
            autoFocus={autoFocus && index === 0}
            disabled={disabled}
            style={CELL}
            value={draft?.index === index ? draft.text : shown[index]}
            // `onChange` is silent when the digit typed is the one already there.
            onInput={(event) => onInput(index, event)}
            onCompositionStart={() => {
              composing.current = true;
            }}
            onCompositionEnd={(event) => onCompositionEnd(index, event)}
            onKeyDown={(event) => onKeyDown(index, event)}
            onFocus={(event) => {
              // Digits are entered in order: past the first empty cell there is nothing to fill.
              const next = nextCell(latest.current);
              if (index > next) {
                focus(next);
                return;
              }
              setStop(index);
              event.currentTarget.select();
            }}
          />
        ))}
      </div>
    </div>
  );
});
