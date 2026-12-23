/**
 * Default countries whose numbering accepts many foreign mobiles as its own:
 * there the field asks, unless the digits open like a mobile of the country.
 */
import { afterEach, describe, expect, it } from "vitest";
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString } from "libphonenumber-js/min";
import type { CountryCode } from "libphonenumber-js/min";
import { parsePhoneNumberFromString as parseExact } from "libphonenumber-js/max";
import examples from "libphonenumber-js/examples.mobile.json";
import { foreignNumber } from "../src/model/phoneNumber.js";

// These tests never wait; without a pause the runner loses touch with the worker.
afterEach(() => new Promise((resolve) => setTimeout(resolve)));

const COUNTRIES = getCountries();
const ASKING = "AT BR CN DE ID IN LU PK RS".split(" ") as CountryCode[];
const LISTED = "RU KZ UA BY UZ KG AM GE DE US GB TR AE IN BR ID".split(" ") as CountryCode[];

function mobiles(country: CountryCode, count: number): string[] {
  let seed = [...country].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 11);
  const digit = (): string => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return String(Math.floor((seed / 0x80000000) * 10));
  };
  const { length } = examples[country];
  const found: string[] = [];
  for (let attempt = 0; attempt < 20_000 && found.length < count; attempt += 1) {
    const national = Array.from({ length }, digit).join("");
    const parsed = parseExact(`+${getCountryCallingCode(country)}${national}`);
    if (parsed?.isValid() !== true || parsed.nationalNumber !== national || parsed.country !== country) continue;
    if (parsed.getType()?.includes("MOBILE") === true) found.push(national);
  }
  return found;
}

/** Foreign example mobiles read as numbers of `country` when written without a `+`. */
function swallowed(country: CountryCode): { readonly taken: string[]; readonly of: number } {
  const dial = getCountryCallingCode(country);
  const foreign = COUNTRIES.filter((other) => getCountryCallingCode(other) !== dial)
    .map((other) => getCountryCallingCode(other) + examples[other])
    .filter((digits) => !digits.startsWith(dial));
  const taken = foreign.filter((digits) => {
    const parsed = parsePhoneNumberFromString(digits, country);
    return parsed?.isValid() === true && parsed.number !== `+${digits}`;
  });
  return { taken, of: foreign.length };
}

describe("asking about digits a country takes for its own", () => {
  it("covers every country that takes more than a fifth of foreign mobiles", () => {
    const greedy = COUNTRIES.filter((country) => {
      const { taken, of } = swallowed(country);
      return taken.length / of > 0.2;
    });
    expect(ASKING).toEqual(expect.arrayContaining(greedy));
  });

  it.each(ASKING)("%s: most of them are asked about", (country) => {
    const { taken } = swallowed(country);
    const asked = taken.filter((digits) => foreignNumber(digits, country) !== null);
    console.info(`${country}: ${String(asked.length)} of ${String(taken.length)} asked about`);
    expect(asked.length / taken.length).toBeGreaterThan(0.6);
  });

  it.each([...new Set([...LISTED, ...ASKING])])("%s: its own mobiles never are, at any keystroke", (country) => {
    const numbers = mobiles(country, 200);
    expect(numbers.length).toBeGreaterThan(100);
    const asked = numbers.filter((national) =>
      [...national].some((_, index) => foreignNumber(national.slice(0, index + 1), country) !== null)
    );
    expect(asked).toEqual([]);
  });
});
