/**
 * Everything this package knows about phone numbers, and the ONLY module that
 * imports a phone library. To swap the library, rewrite this file.
 *
 * A number being entered is its international digits without the `+`
 * ("79000000000"), called `digits` below. The `+` is ours to draw, never the
 * person's to type.
 *
 * Reached from `@stapel/auth-react/phone` and the default skin only; the root
 * entry must not import it, so a host with its own phone UI never bundles the
 * metadata.
 */
import {
  AsYouType,
  Metadata,
  getCountries,
  getCountryCallingCode,
  isSupportedCountry,
  parseDigits,
  parsePhoneNumberFromString,
  validatePhoneNumberLength,
} from "libphonenumber-js/min";
import type { CountryCode, PhoneNumber } from "libphonenumber-js/min";
import { asciiDigits } from "./asciiDigits.js";

/** Why a number cannot be submitted. */
export type PhoneProblem = "incomplete" | "too_long" | "invalid";

const PLUS = /[+\uFF0B]/;

function supported(country: string | null): CountryCode | undefined {
  return country !== null && isSupportedCountry(country) ? country : undefined;
}

/**
 * Codes in use under +7, with the next digit for Kazakh landlines. The trunk prefix 8 also opens Russian codes and the
 * `min` metadata accepts any code, so without this a digit too many after
 * 843 123 45 67 would read as the trunk form of another number.
 * `test/plusSevenCodes.test.ts` holds it to the library's full metadata.
 */
const RU_CODE =
  /^(?:3(?:0[12]|36|4[1-35-79]|5[1-3]|65|8[1-58]|9[0145])|4(?:01|1[1356]|2[13467]|7[1-5]|8[1-7]|9[1-689])|8(?:0[03489]|1[1-8]|2[01]|3[13-6]|4[0-8]|5[15-7]|6[0-35-79]|7[1-37-9])|9)/;
const KZ_CODE = /^(?:7(?:0[0-25-8]|1(?:[06][2-6]|[135][2-5]|8[2-57]|2[235]|4[2-59]|72)|2(?:[12368][2-5]|[49][235]|5[2-6]|7[2-579])|47|51|6[0-4]|7[15-8]|85)|80[089])/;

/** Whether national digits under +7 open with a code of `country`. */
export function hasCodeInUse(national: string, country: "RU" | "KZ"): boolean {
  return (country === "RU" && RU_CODE.test(national)) || KZ_CODE.test(national);
}

function planOf(country: CountryCode): Metadata["numberingPlan"] {
  const metadata = new Metadata();
  metadata.selectNumberingPlan(country);
  return metadata.numberingPlan;
}

/** The digits after `00`, where the country dials abroad with something else. */
function afterDoubleZero(digits: string, country: CountryCode): string | undefined {
  if (!digits.startsWith("00")) return undefined;
  // Missing from the library's typings.
  const plan = planOf(country) as { IDDPrefix?: () => string | undefined } | undefined;
  const own = plan?.IDDPrefix?.();
  const longer = own === undefined ? null : new RegExp(`^(?:${own})`).exec(digits);
  return (longer?.[0].length ?? 0) > 2 ? undefined : digits.slice(2);
}

/**
 * Eleven digits opening with 8 under +7 that are a whole number and a stray
 * digit: what would follow the trunk prefix is no code in use.
 */
function hasStrayDigit(digits: string, country: CountryCode): boolean {
  return (
    (country === "RU" || country === "KZ") &&
    /^8\d{10}$/.test(digits) &&
    hasCodeInUse(digits, country) &&
    !hasCodeInUse(digits.slice(1), country)
  );
}

/** `+digits` that are a whole number and one digit too many. */
function hasExtraDigit(text: string): boolean {
  if (text.startsWith("+7")) return hasStrayDigit(text.slice(2), "RU");
  const parsed = parsePhoneNumberFromString(text);
  if (parsed === undefined || parsed.number.length >= text.length) return false;
  const whole = text.slice(0, -1);
  const shorter = parsePhoneNumberFromString(whole);
  return shorter?.isValid() === true && shorter.number === whole;
}

/** Parse `+digits`; an extra digit is never dropped to reach a number. */
function parseInternational(text: string): PhoneNumber | undefined {
  if (hasExtraDigit(text)) return undefined;
  const parsed = parsePhoneNumberFromString(text);
  // A local number completed with an area code has digits nobody entered.
  return parsed !== undefined && parsed.number.length <= text.length ? parsed : undefined;
}

/** Digits of the valid number `+digits` stands for, or undefined. */
function validDigits(text: string): string | undefined {
  const parsed = parseInternational(text);
  return parsed !== undefined && isValidNumber(parsed) ? parsed.number.slice(1) : undefined;
}

/** Calling code digits of a country ("7"), or "" when unknown. */
export function dialDigits(country: string | null): string {
  const known = supported(country);
  return known === undefined ? "" : getCountryCallingCode(known);
}

/** The text carries an explicit international `+`. */
export function hasPlus(text: string): boolean {
  return PLUS.test(text);
}

/** The digits of `text`, whatever script they are written in. */
export function digitsOf(text: string): string {
  return asciiDigits(text).replace(/\D/g, "");
}

/** The digits of a pasted number, less an extension the library recognises. */
export function pastedDigits(text: string, country: string | null): string {
  const digits = digitsOf(text);
  const ext = parsePhoneNumberFromString(asciiDigits(text), supported(country))?.ext ?? "";
  return ext !== "" && digits.endsWith(ext) ? digits.slice(0, -ext.length) : digits;
}

/** What the field shows: always a `+`, grouped as the country groups it. */
export function formatPhoneDigits(digits: string): string {
  const plain = `+${digits}`;
  if (digits === "") return plain;
  const shown = new AsYouType().input(plain);
  // The caret model counts digits, so a formatter that drops one is ignored.
  return parseDigits(shown) === digits ? shown : plain;
}

/** The library's reading of bare digits in `country`, unless it made some up. */
function nationalReading(digits: string, country: CountryCode): PhoneNumber | undefined {
  const parsed = parsePhoneNumberFromString(digits, country);
  return parsed?.isPossible() === true && parsed.nationalNumber.length <= digits.length
    ? parsed
    : undefined;
}

/**
 * Countries where digits valid both ways are more often a national number
 * written without its trunk prefix than the country's own code and a number.
 */
const NATIONAL_FIRST: ReadonlySet<CountryCode> = new Set<CountryCode>(["MM"]);

/** The number exists as far as this module can tell. */
function isValidNumber(number: PhoneNumber): boolean {
  if (!number.isValid()) return false;
  return number.countryCallingCode !== "7" || hasCodeInUse(number.nationalNumber, "RU");
}

/** The country writes this number with a trunk prefix, and the digits have none. */
function lacksTrunk(number: PhoneNumber, digits: string): boolean {
  return number.nationalNumber === digits && parseDigits(number.formatNational()) !== digits;
}

/** `digits` run past the national numbers of `country`. */
function outgrown(digits: string, country: CountryCode, dial: string): boolean {
  const lengths = planOf(country)?.possibleLengths() ?? [];
  if (lengths.includes(digits.length)) return false;
  if (digits.length > Math.max(...lengths)) return true;
  // Lengths may have gaps: past a whole number is past them too.
  return [...dial].some((_, dropped) => {
    const whole = digits.slice(0, -1 - dropped);
    const parsed = parsePhoneNumberFromString(whole, country);
    return parsed?.isValid() === true && parsed.nationalNumber === whole;
  });
}

/** A digit or two more would make `digits` a valid national number. */
function stillGrowing(digits: string, country: CountryCode): boolean {
  return ["0", "1", "5", "00", "11", "55"].some((more) => {
    const parsed = parsePhoneNumberFromString(digits + more, country);
    return parsed?.isValid() === true && parsed.nationalNumber === digits + more;
  });
}

export interface PhoneReading {
  readonly digits: string;
  /** Read as a number, as opposed to kept as entered. */
  readonly complete: boolean;
}

/**
 * Read digits written without a `+` in `country`: MODULE.md, "Phone and
 * one-time-code entry", rules 3 to 6. `typed` digits may be the beginning of a
 * longer number, so they stay national while they can still become a national
 * number, and they never move to another dial code.
 */
export function readBareDigits(digits: string, country: string | null, typed: boolean): PhoneReading {
  const known = supported(country);
  if (known === undefined) {
    const open = digits.startsWith("00") ? digits.slice(2) : digits;
    return { digits: open, complete: validDigits(`+${open}`) !== undefined };
  }
  const dial = getCountryCallingCode(known);
  const asEntered: PhoneReading = { digits: dial + digits, complete: false };
  const read = (found: string): PhoneReading => ({ digits: found, complete: true });
  if (hasStrayDigit(digits, known)) return asEntered;

  const parsed = nationalReading(digits, known);
  // The library itself may have taken the country's own code off.
  const national = parsed?.number === `+${digits}` ? undefined : parsed;
  const valid = national !== undefined && isValidNumber(national);
  const own = digits.startsWith(dial);
  const abroad = afterDoubleZero(digits, known);
  const international = validDigits(`+${abroad ?? digits}`);

  if (national !== undefined && valid) {
    const code = own && international !== undefined && !NATIONAL_FIRST.has(known) && lacksTrunk(national, digits);
    return read(code ? international : national.number.slice(1));
  }
  if (international !== undefined) {
    // Typed digits never take another country's code: see `foreignNumber`.
    const settled = own && !stillGrowing(digits, known);
    if (abroad !== undefined || !typed || settled) return read(international);
  }
  if (national !== undefined) return read(national.number.slice(1));
  // Too long for a national number, not yet long enough after the country's own code.
  if (own && outgrown(digits, known, dial) && phoneProblem(`+${digits}`) === "incomplete") return read(digits);
  return asEntered;
}

/**
 * How mobile numbers open in the countries whose numbering accepts more than a
 * fifth of other countries' mobiles as its own. There a national reading proves
 * little, so the field asks about any other opening.
 * `test/phoneSwallowed.test.ts` holds it to the library's full metadata.
 */
const MOBILE: { readonly [country in CountryCode]?: RegExp } = {
  AT: /^6[5-9]/,
  BR: /^\d\d9/,
  CN: /^1[3-9]/,
  DE: /^1[5-7]/,
  ID: /^8/,
  IN: /^[6-9]/,
  LU: /^6/,
  PK: /^3/,
  RS: /^6/,
};

/**
 * The number of another dial code that digits entered without a `+` would be
 * after one, for the field to ask about; `null` when they are, or may become, a
 * number of `country`.
 */
export function foreignNumber(digits: string, country: string | null): string | null {
  const known = supported(country);
  if (known === undefined) return null;
  const dial = getCountryCallingCode(known);
  const found = validDigits(`+${digits}`);
  if (found === undefined || digits.startsWith(dial)) return null;
  const national = nationalReading(digits, known);
  if (national !== undefined && isValidNumber(national)) return MOBILE[known]?.test(digits) === false ? found : null;
  // Once refused, the digits are not waiting for more.
  if (stillGrowing(digits, known) && phoneProblem(`+${dial}${digits}`) !== "too_long") return null;
  const shortest = Math.min(...(planOf(known)?.possibleLengths() ?? []));
  return national !== undefined || digits.length > shortest ? found : null;
}

/**
 * `e164` is refused under the dial code of `country`, while its digits after
 * that code are, or are becoming, a number of another country: the person may
 * have left out the `+`.
 */
export function mayLackPlus(e164: string, country: string | null): boolean {
  const dial = dialDigits(country);
  if (dial === "" || !e164.startsWith(`+${dial}`)) return false;
  const digits = e164.slice(1 + dial.length);
  const code = callingCodeOf(digits);
  if (code === null || code === dial) return false;
  const problem = phoneProblem(e164);
  const abroad = phoneProblem(`+${digits}`);
  if (problem !== null && isKnownPhone(`+${digits}`)) return true;
  // After a whole national number the extra digits are more likely a slip.
  return problem === "too_long" && (abroad === null || abroad === "incomplete") && !extendsKnownNumber(e164);
}

/** Read a whole pasted, autofilled or stored number; a `+` makes it international. */
export function readPhoneDigits(text: string, country: string | null): string {
  const digits = pastedDigits(text, country);
  if (digits === "" || hasPlus(text)) return validDigits(`+${digits}`) ?? digits;
  return readBareDigits(digits, country, false).digits;
}

/** The bundled metadata knows the number; one it does not may still exist. */
export function isKnownPhone(e164: string): boolean {
  return validDigits(e164) !== undefined;
}

/** The E.164 value to submit; an unrecognised number goes out as entered. */
export function phoneDigitsToE164(digits: string): string {
  if (digits === "") return "";
  const plain = `+${digits}`;
  const parsed = parseInternational(plain);
  return parsed?.isPossible() === true ? parsed.number : plain;
}

/** Calling code the number opens with, or null while it has none. */
export function callingCodeOf(digits: string): string | null {
  const typed = new AsYouType();
  typed.input(`+${digits}`);
  return typed.getCallingCode() ?? null;
}

/** The calling code serves several countries. */
export function isSharedCode(callingCode: string): boolean {
  return getCountries().filter((country) => getCountryCallingCode(country) === callingCode).length > 1;
}

/** ISO country of the number, or null while it is ambiguous. */
export function phoneCountry(digits: string): string | null {
  const typed = new AsYouType();
  typed.input(`+${digits}`);
  return typed.getCountry() ?? null;
}

/**
 * What stops an E.164 value from being submitted. Only the length is judged:
 * numbering plans change faster than bundled metadata, and the server decides
 * whether a well-formed number exists.
 */
export function phoneProblem(e164: string): PhoneProblem | null {
  const parsed = parseInternational(e164);
  if (hasExtraDigit(e164)) return "too_long";
  if (parsed !== undefined && hasPossibleLength(parsed)) return null;
  switch (validatePhoneNumberLength(e164)) {
    case "TOO_LONG":
      return "too_long";
    case "TOO_SHORT":
      return "incomplete";
    case "INVALID_LENGTH":
      return extendsValidNumber(e164) ? "too_long" : "incomplete";
    case "NOT_A_NUMBER":
    case "INVALID_COUNTRY":
      return "invalid";
    default:
      return null;
  }
}

/** Some country of the calling code has numbers this long; the library asks only the main one. */
function hasPossibleLength({ countryCallingCode, nationalNumber }: PhoneNumber): boolean {
  return getCountries().some(
    (country) =>
      getCountryCallingCode(country) === countryCallingCode &&
      planOf(country)?.possibleLengths().includes(nationalNumber.length) === true
  );
}

/** A number of a pattern the library accepts with extra digits at the end. */
function extendsValidNumber(e164: string): boolean {
  return shorterThan(e164).some((shorter) => parseInternational(shorter)?.isValid() === true);
}

/** The same for a number whose code is in use. */
function extendsKnownNumber(e164: string): boolean {
  return shorterThan(e164).some(isKnownPhone);
}

function shorterThan(e164: string): string[] {
  return Array.from({ length: Math.max(0, e164.length - 7) }, (_, cut) => e164.slice(0, -1 - cut));
}
