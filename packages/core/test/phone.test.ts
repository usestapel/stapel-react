/**
 * `@stapel/core/phone` against `fixtures/phone-cases.json`, the decision table
 * clients in other languages run too, and against the metadata of
 * libphonenumber-js (a test-only dependency), which the table is held to.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import metadata from "libphonenumber-js/metadata.full.json";
import { flagEmoji, phoneCountry } from "../src/phone.js";
import cases from "./fixtures/phone-cases.json";

const codes = metadata.country_calling_codes as Record<string, string[]>;
const NANP = codes["1"] ?? [];

describe("phone-cases.json", () => {
  const rows: readonly { input: string; iso2: string | null; prefer?: string }[] = cases;

  it.each(rows)("$input (prefer $prefer) -> $iso2", ({ input, iso2, prefer }) => {
    expect(phoneCountry(input, { prefer })?.iso2 ?? null).toBe(iso2);
  });
});

describe("against the library's metadata", () => {
  it("names the main country of every calling code", () => {
    const wrong = Object.entries(codes).flatMap(([code, countries]) => {
      const found = phoneCountry(`+${code}`);
      return found?.iso2 === countries[0] && found?.callingCode === code ? [] : [`+${code} ${String(found?.iso2)}`];
    });
    expect(wrong).toEqual([]);
  });

  it("knows no calling code the library lacks", () => {
    const extra: string[] = [];
    for (let prefix = 1; prefix <= 999; prefix += 1) {
      const found = phoneCountry(`+${String(prefix)}`);
      if (found !== null && !(found.callingCode in codes)) extra.push(String(prefix));
    }
    expect(extra).toEqual([]);
  });

  it("lets every country sharing a code be preferred, and no other", () => {
    const everyone = Object.values(codes).flat();
    const wrong: string[] = [];
    for (const [code, countries] of Object.entries(codes)) {
      for (const prefer of everyone) {
        const found = phoneCountry(`+${code}`, { prefer })?.iso2;
        const expected = countries.includes(prefer) ? prefer : countries[0];
        if (found !== expected) wrong.push(`+${code} prefer ${prefer}: ${String(found)}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  // Every exchange under an area code, so that a sparsely assigned one is seen.
  function countriesOf(area: number): string[] {
    const found = new Set<string>();
    for (let exchange = 200; exchange <= 999; exchange += 1) {
      for (const line of ["0100", "2345", "6789"]) {
        const number = parsePhoneNumberFromString(`+1${String(area)}${String(exchange)}${line}`);
        if (number?.isValid() === true && number.country !== undefined) found.add(number.country);
      }
    }
    return [...found];
  }

  // Asynchronous: this takes minutes on a slow machine, and a worker that does
  // not answer the runner for one is failed with every test green.
  it("splits +1 by area code as the library does", async () => {
    const wrong: string[] = [];
    const seen = new Set<string>();
    for (let area = 200; area <= 999; area += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      const countries = countriesOf(area);
      const expected = countries[0] ?? "US";
      expect(countries.length, String(area)).toBeLessThanOrEqual(1);
      countries.forEach((country) => seen.add(country));
      const found = phoneCountry(`+1${String(area)}`)?.iso2;
      if (found !== expected) wrong.push(`${String(area)}: ${String(found)}, library ${expected}`);
    }
    expect(wrong).toEqual([]);
    expect([...seen].sort()).toEqual([...NANP].sort());
  }, 300_000);

  // The library opens Kazakh numbers with 7 alone; 6 is Kazakhstan's too in the
  // ITU numbering plan (+7 6 and +7 7), with no number in the metadata yet.
  it("splits +7 between Russia and Kazakhstan", () => {
    const countries = metadata.countries as unknown as Record<"RU" | "KZ", unknown[]>;
    expect(countries.KZ[10]).toBe("7");
    expect(countries.RU[10]).toBe("[3489]");
    for (let digit = 0; digit <= 9; digit += 1) {
      const kazakh = digit === 6 || digit === 7;
      expect(phoneCountry(`+7${String(digit)}`)?.iso2, String(digit)).toBe(kazakh ? "KZ" : "RU");
    }
    for (const national of ["6001234567", "6123456789", "6999999999"]) {
      expect(parsePhoneNumberFromString(`+7${national}`)?.isValid() ?? false).toBe(false);
    }
  });
});

// Safari before 16.4 refuses a lookbehind, and the whole module with it.
describe("the source", () => {
  it("has no lookbehind and no named group", () => {
    expect(readFileSync("src/phone.ts", "utf8")).not.toContain("(?<");
  });
});

describe("flagEmoji", () => {
  it("spells the ISO code in regional indicators", () => {
    expect(flagEmoji("RU")).toBe("\u{1F1F7}\u{1F1FA}");
    expect(flagEmoji("kz")).toBe("\u{1F1F0}\u{1F1FF}");
  });

  it("is empty for anything that is not two letters", () => {
    expect(flagEmoji("")).toBe("");
    expect(flagEmoji("001")).toBe("");
  });
});
