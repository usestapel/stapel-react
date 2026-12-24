/**
 * The code field drawn by antd's own `Input.OTP`, for a host that asked for it:
 * `createAuthRuntime({ codeCells: "antd" })`. What it does not do: MODULE.md,
 * "Restyling the code cells".
 */
import { Input } from "antd";
import type { ComponentProps, ElementRef, ForwardRefExoticComponent, Ref, RefAttributes } from "react";
import { forwardRef } from "react";
import { asciiDigits } from "../model/asciiDigits.js";
import type { OtpFieldProps, OtpFieldRef } from "./OtpField.js";

/** A row of up to 20rem; antd holds each cell to the width of its digit. */
const STYLES = {
  root: { maxWidth: "min(100%, 20rem)", width: "100%" },
  input: {
    aspectRatio: "3 / 4",
    height: "auto",
    minWidth: 0,
    flex: "1 1 0",
    paddingInline: 0,
    textAlign: "center",
  },
} satisfies ComponentProps<typeof Input.OTP>["styles"];

/** Digits of any script. antd passes an empty cell as a space, which holds its place. */
function digitsOnly(text: string, length: number): string {
  const ascii = asciiDigits(text);
  const digits = ascii.replace(/\D/g, "");
  return digits.length < length ? ascii.replace(/[^\d ]/g, "") : digits;
}

export const AntdCodeCells: ForwardRefExoticComponent<OtpFieldProps & RefAttributes<OtpFieldRef>> =
  forwardRef<OtpFieldRef, OtpFieldProps>(function AntdCodeCells({ antdSize, length = 6, status, ...props }, ref) {
    const cells = (
      <Input.OTP
        {...props}
        ref={ref as Ref<ElementRef<typeof Input.OTP>>}
        length={length}
        inputMode="numeric"
        autoComplete="one-time-code"
        formatter={(text) => digitsOnly(text, length)}
        {...(status === undefined ? {} : { status })}
        {...(antdSize ? {} : { styles: STYLES })}
      />
    );
    return antdSize ? cells : <div style={{ display: "flex", justifyContent: "center", width: "100%" }}>{cells}</div>;
  });
