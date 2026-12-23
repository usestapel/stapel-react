/**
 * The one-line field that takes an authenticator code or, toggled, a backup
 * code. Only the first is digits and a one-time code to the browser; its digits
 * may come in any script, and are rewritten only once a composition has ended.
 */
import type { ChangeEvent, ReactElement } from "react";
import { Input } from "antd";
import type { InputProps } from "antd";
import { asciiDigits } from "../model/asciiDigits.js";

export function TotpCodeInput({ backup, onChange, onCompositionEnd, ...rest }: InputProps & { readonly backup: boolean }): ReactElement {
  return (
    <Input
      {...rest}
      inputMode={backup ? "text" : "numeric"}
      autoComplete={backup ? "off" : "one-time-code"}
      onChange={(event) => {
        const { target } = event;
        const composing = (event.nativeEvent as Partial<InputEvent>).isComposing === true;
        const ascii = backup || composing ? target.value : asciiDigits(target.value);
        if (ascii !== target.value) target.value = ascii;
        onChange?.(event);
      }}
      onCompositionEnd={(event) => {
        onCompositionEnd?.(event);
        const { currentTarget: input } = event;
        const ascii = backup ? input.value : asciiDigits(input.value);
        if (ascii === input.value) return;
        input.value = ascii;
        // The last `input` event came before the rewrite.
        onChange?.(event as unknown as ChangeEvent<HTMLInputElement>);
      }}
    />
  );
}
