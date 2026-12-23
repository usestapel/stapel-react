/**
 * The phone input of every panel of this skin: `usePhoneEntry` on an antd
 * `Input`. The value is E.164 and `""` while only the dial code is shown, so it
 * drops into a `Form.Item` as is. The line under the field, always reserved so
 * that nothing below it moves, says a change of dial code or asks whether typed
 * digits are another country's number.
 */
import { useCallback, useRef } from "react";
import type { ReactElement, RefObject } from "react";
import { Button, Input, Typography } from "antd";
import type { FormRule, InputProps, InputRef } from "antd";
import { useI18n, useT } from "@stapel/core";
import { fontSize } from "@stapel/tokens";
import { AUTH_I18N_KEYS } from "../i18n/keys.js";
import type { AuthI18nKey } from "../i18n/keys.js";
import { isKnownPhone, phoneProblem } from "../model/phoneNumber.js";
import type { PhoneProblem } from "../model/phoneNumber.js";
import { usePhoneCountry } from "../model/usePhoneCountry.js";
import { usePhoneEntry } from "../model/usePhoneEntry.js";
import { PhoneFlag } from "./PhoneFlag.js";
import type { PhoneFlagOverrides } from "./PhoneFlag.js";
import type { PhoneNote, PhoneSwitch } from "../model/usePhoneEntry.js";

export type PhoneFieldProps = Omit<
  InputProps,
  "value" | "defaultValue" | "onChange" | "type" | "inputMode" | "autoComplete" | "dir" | "ref"
> & {
  readonly value?: string;
  readonly onChange?: (e164: string) => void;
  /** From {@link usePhoneItem}: how a refusal of the value is to be worded. */
  readonly note: RefObject<PhoneNote>;
  readonly flagOverrides?: PhoneFlagOverrides | undefined;
};

/** Of the line under the field: tall enough to tap the question in it. */
const LINE_HEIGHT = 24;
const LINE = "stapel-auth-phone-line";
/** Spoken, not shown. */
const SAID = "stapel-auth-phone-said";
// On a 320px phone the English hint only just misses one line, and a second one
// would push the submit button down.
const LINE_CSS = `
.${LINE} { position: relative; min-height: ${String(LINE_HEIGHT)}px; }
.${LINE} .${SAID} { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
@media (max-width: 340px) {
  .ant-form-item:has(.${LINE}) .ant-form-item-explain { font-size: ${String(fontSize.xs.fontSize)}px; }
}
`;

export function PhoneField(props: PhoneFieldProps): ReactElement {
  const { value, onChange, onFocus, note, flagOverrides, ...rest } = props;
  const t = useT();
  const { locale } = useI18n();
  const phone = usePhoneEntry({
    country: usePhoneCountry(),
    value,
    onChange: (e164, next) => {
      note.current = next;
      onChange?.(e164);
    },
  });
  const { ref: bind, ...input } = phone.input;
  const node = useRef<HTMLInputElement | null>(null);
  const ref = useCallback(
    (instance: InputRef | null): void => {
      node.current = instance?.input ?? null;
      bind(node.current);
    },
    [bind]
  );
  const { suggestion, switched } = phone;
  const question =
    suggestion === null ? null : t(AUTH_I18N_KEYS.phoneSuggestion, { number: suggestion.formatted });
  const caretToEnd = (): void => {
    requestAnimationFrame(() => {
      const field = node.current;
      if (field !== null && field.ownerDocument.activeElement === field) {
        field.setSelectionRange(field.value.length, field.value.length);
      }
    });
  };
  return (
    <>
      <style href={LINE} precedence="default">
        {LINE_CSS}
      </style>
      <Input
        {...rest}
        {...(phone.prefixCountry === undefined
          ? {}
          : {
              prefix: (
                <PhoneFlag
                  country={phone.prefixCountry}
                  label={regionName(phone.prefixCountry?.iso2, locale)}
                  overrides={flagOverrides}
                />
              ),
            })}
        {...input}
        ref={ref}
        onFocus={(event) => {
          onFocus?.(event);
          // Browsers focus a prefilled field at its start, before the dial code.
          if (phone.empty) caretToEnd();
        }}
      />
      <div className={LINE}>
        {/* The question is a button, which a live region must not hold: it is said by its text. */}
        <Typography.Text type="secondary" role="status" {...(question === null ? {} : { className: SAID })}>
          {question ??
            (switched === null ? "" : t(AUTH_I18N_KEYS.phoneCountryChanged, { country: countryName(switched, locale) }))}
        </Typography.Text>
        {suggestion === null ? null : (
          <Button
            type="link"
            data-analytics="none"
            data-analytics-reason="local-ui-phone-suggestion"
            style={{ height: LINE_HEIGHT, padding: 0 }}
            onClick={() => {
              suggestion.accept();
              node.current?.focus();
              caretToEnd();
            }}
          >
            {question}
          </Button>
        )}
      </div>
    </>
  );
}

/** "Germany (+49)", or the dial code alone where it names no country. */
function countryName({ country, dialCode }: PhoneSwitch, locale: string): string {
  const name = regionName(country, locale);
  return name === null ? dialCode : `${name} (${dialCode})`;
}

/** The localised name of an ISO code, `null` where the platform has none. */
function regionName(country: string | null | undefined, locale: string): string | null {
  if (!country || typeof Intl.DisplayNames !== "function") return null;
  try {
    return new Intl.DisplayNames([locale], { type: "region", fallback: "none" }).of(country) ?? null;
  } catch {
    // A tag such as "en_US" is refused with a RangeError.
    return null;
  }
}

const PROBLEM_COPY: Record<PhoneProblem, AuthI18nKey> = {
  incomplete: AUTH_I18N_KEYS.phoneIncomplete,
  too_long: AUTH_I18N_KEYS.phoneTooLong,
  invalid: AUTH_I18N_KEYS.phoneInvalid,
};

export interface PhoneItem {
  readonly rules: FormRule[];
  /** Hand it to the field. */
  readonly note: RefObject<PhoneNote>;
}

/**
 * `Form.Item` rules for a {@link PhoneField}. As the number is typed: extra
 * digits are refused, and a possible number the metadata does not know gets a
 * warning that does not block. An unfinished number is refused on submit.
 */
export function usePhoneItem(options: { readonly required: boolean }): PhoneItem {
  const t = useT();
  const { required } = options;
  const note = useRef<PhoneNote>({ mayLackPlus: false, suggested: false });
  const refuse = (problem: PhoneProblem): Promise<never> =>
    Promise.reject(
      new Error(t(note.current.mayLackPlus ? AUTH_I18N_KEYS.phoneStartWithPlus : PROBLEM_COPY[problem]))
    );
  // More digits cannot help: too many already, or a whole number of another country.
  const refusedAtOnce = (value = ""): PhoneProblem | null => {
    const problem = value === "" ? null : phoneProblem(value);
    return problem === "too_long" || (problem === "incomplete" && note.current.suggested) ? problem : null;
  };
  const rules: FormRule[] = [
    {
      validator: (_rule, value: string | undefined) => {
        const problem = refusedAtOnce(value);
        return problem === null ? Promise.resolve() : refuse(problem);
      },
    },
    {
      validateTrigger: "onSubmit",
      validator: (_rule, value: string | undefined) => {
        const problem = value ? phoneProblem(value) : required ? "incomplete" : null;
        return problem === null || refusedAtOnce(value) !== null ? Promise.resolve() : refuse(problem);
      },
    },
    {
      warningOnly: true,
      validator: (_rule, value: string | undefined) =>
        value && phoneProblem(value) === null && !isKnownPhone(value)
          ? Promise.reject(new Error(t(AUTH_I18N_KEYS.phoneUnknown)))
          : Promise.resolve(),
    },
  ];
  return { rules, note };
}
