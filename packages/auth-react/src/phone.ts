/**
 * `@stapel/auth-react/phone` — the phone field's logic for a host with its own
 * markup. A separate entry because it carries phone-number metadata; the root
 * entry never imports it.
 *
 * ```tsx
 * const phone = usePhoneEntry({ country: usePhoneCountry(), value, onChange });
 * <input {...phone.input} />
 * ```
 */
export { usePhoneEntry } from "./model/usePhoneEntry.js";
export type { PhoneEntry, PhoneEntryOptions, PhoneNote, PhoneSuggestion, PhoneSwitch } from "./model/usePhoneEntry.js";
export { isKnownPhone, phoneProblem } from "./model/phoneNumber.js";
export type { PhoneProblem } from "./model/phoneNumber.js";
export { usePhoneCountry } from "./model/usePhoneCountry.js";
export type { AuthPhoneOptions } from "./model/usePhoneCountry.js";
