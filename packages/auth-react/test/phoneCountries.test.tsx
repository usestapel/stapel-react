/**
 * Number entry over every country of the library, through a mounted field.
 *
 * The invariant: what is entered never becomes another valid number. The value
 * is the number itself, or one that is refused or warned about. Digits that are
 * valid both as a national number and after a `+` follow one rule, see
 * `bothValid`.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useState } from "react";
import type { ReactElement } from "react";
import { getCountries, getCountryCallingCode, parsePhoneNumberFromString } from "libphonenumber-js/min";
import type { CountryCode } from "libphonenumber-js/min";
import { parsePhoneNumberFromString as parseExact } from "libphonenumber-js/max";
import examples from "libphonenumber-js/examples.mobile.json";
import { isKnownPhone, phoneProblem, usePhoneEntry } from "../src/phone.js";
import { paste, typeText } from "./typing.js";

afterEach(async () => {
  cleanup();
  // These tests never wait; without a pause the runner loses touch with the worker.
  await new Promise((resolve) => setTimeout(resolve));
});

const COUNTRIES = getCountries();
const RANDOM_PER_COUNTRY = 3;

interface Sample {
  readonly country: CountryCode;
  readonly dial: string;
  readonly national: string;
  readonly withTrunk: string;
  readonly e164: string;
}

function sample(country: CountryCode, national: string): Sample | undefined {
  const dial = getCountryCallingCode(country);
  const parsed = parseExact(`+${dial}${national}`);
  if (parsed?.isValid() !== true || parsed.nationalNumber !== national) return undefined;
  return { country, dial, national, withTrunk: parsed.formatNational(), e164: parsed.number };
}

function isOrdinary(number: Sample): boolean {
  const parsed = parseExact(number.e164);
  return parsed?.country === number.country && /^(FIXED|MOBILE)/.test(parsed.getType() ?? "");
}

function isMobile(number: Sample): boolean {
  const parsed = parseExact(number.e164);
  return parsed?.country === number.country && (parsed.getType() ?? "").includes("MOBILE");
}

/** Real mobile and fixed-line numbers by the full metadata; the same on every run. */
function randomSamples(
  country: CountryCode,
  count = RANDOM_PER_COUNTRY,
  wanted: (number: Sample) => boolean = isOrdinary
): Sample[] {
  let seed = [...country].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7);
  const next = (below: number): number => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((seed / 0x80000000) * below);
  };
  const usual = examples[country].length;
  const found: Sample[] = [];
  for (let attempt = 0; attempt < 6000 && found.length < count; attempt += 1) {
    const length = next(3) === 0 ? usual + next(5) - 2 : usual;
    const hit = sample(country, Array.from({ length }, () => String(next(10))).join(""));
    if (hit !== undefined && wanted(hit)) found.push(hit);
  }
  return found;
}

type Form = "national" | "trunk" | "code without +" | "international";
type How = "typed" | "pasted";
const FORMS: readonly Form[] = ["national", "trunk", "code without +", "international"];

function written(number: Sample, form: Form): string {
  if (form === "national") return number.national;
  if (form === "trunk") return number.withTrunk;
  return form === "international" ? number.e164 : number.e164.slice(1);
}

interface Entered {
  readonly value: string;
  readonly shown: string;
  readonly steps: readonly string[];
}

function enter(country: string, text: string, how: How): Entered {
  const steps: string[] = [];
  function Field(): ReactElement {
    const [value, setValue] = useState("");
    const phone = usePhoneEntry({
      country,
      value,
      onChange: (next) => {
        steps.push(next);
        setValue(next);
      },
    });
    return <input {...phone.input} />;
  }
  const { container, unmount } = render(<Field />);
  const field = container.querySelector("input");
  if (field === null) throw new Error("no field");
  if (how === "typed") typeText(field, text);
  else paste(field, text);
  const shown = field.value;
  unmount();
  return { value: steps.at(-1) ?? "", shown, steps };
}

const known = (value: string): boolean => parsePhoneNumberFromString(value)?.isValid() === true;

/**
 * Digits valid both ways: international where the country writes the national
 * number with a trunk prefix they do not have, else the selected country's.
 * Myanmar keeps its national reading: the other one loses more mobiles there.
 */
function bothValid(country: CountryCode, text: string): string | undefined {
  const digits = text.replace(/\D/g, "");
  const national = parsePhoneNumberFromString(digits, country);
  if (text.includes("+") || national?.isValid() !== true || national.nationalNumber !== digits) return undefined;
  const international = `+${digits}`;
  const lacksTrunk = national.formatNational().replace(/\D/g, "") !== digits;
  const own = digits.startsWith(getCountryCallingCode(country));
  return own && lacksTrunk && country !== "MM" && known(international) ? international : national.number;
}

type Outcome = "right" | "by the rule" | "not accepted silently" | "ANOTHER NUMBER";

function outcome(number: Sample, text: string, got: Entered): Outcome {
  if (got.value === number.e164) return "right";
  if (got.value === bothValid(number.country, text)) {
    return got.shown.startsWith(`+${number.dial} `) ? "by the rule" : "ANOTHER NUMBER";
  }
  return phoneProblem(got.value) !== null || !known(got.value) ? "not accepted silently" : "ANOTHER NUMBER";
}

describe("the full country table", () => {
  it("has an example for every country", () => {
    expect(COUNTRIES.filter((country) => sample(country, examples[country]) === undefined)).toEqual([]);
  });

  describe.each(FORMS)("%s", (form) => {
    it.each<How>(["typed", "pasted"])("%s", (how) => {
      const wrong: Record<string, string> = {};
      for (const country of COUNTRIES) {
        const number = sample(country, examples[country]);
        if (number === undefined) continue;
        const key = `${country} ${form} ${how}`;
        const text = written(number, form);
        const got = enter(country, text, how);
        const result = outcome(number, text, got);
        if (result !== "right") wrong[key] = result === "ANOTHER NUMBER" ? `${text} -> ${got.value}` : result;
      }
      expect(wrong).toEqual({});
    }, 120_000);
  });
});

describe("mobile numbers", () => {
  const LISTED = "RU KZ UA BY UZ KG AM GE DE US GB TR AE IN BR ID".split(" ") as CountryCode[];

  it.each(LISTED)("%s: every form is the number itself, typed and pasted", (country) => {
    const numbers = randomSamples(country, 30, isMobile);
    expect(numbers).toHaveLength(30);
    const wrong: string[] = [];
    for (const number of numbers) {
      for (const form of FORMS) {
        for (const how of ["typed", "pasted"] as const) {
          const text = written(number, form);
          const got = enter(country, text, how);
          if (got.value !== number.e164 || phoneProblem(got.value) !== null) {
            wrong.push(`${form} ${how}: ${text} -> ${got.value}`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it.each<[CountryCode, string, string, string]>([
    ["MM", "95206622", "+9595206622", "pinned: its national reading wins"],
    ["MM", "95240418", "+9595240418", "pinned: so a fixed-line number after its own code is read nationally"],
    ["VN", "847536079", "+847536079", "a national number without its 0 that opens with 84"],
    ["CU", "53391044", "+53391044", "a national number without its 0 that opens with 53"],
    ["DE", "49679674409", "+49679674409", "a national number without its 0 that opens with 49"],
    ["GA", "02709969", "+24102709969", "a former 7-digit number after 0 is a current 8-digit one"],
    ["PL", "483038721", "+48483038721", "written without a trunk prefix: the selected country's"],
  ])("%s %s is read as %s (%s)", (country, text, e164) => {
    expect(enter(country, text, "typed").value).toBe(e164);
    expect(enter(country, text, "pasted").value).toBe(e164);
  });

  it("KZ: a stray digit seldom ends in a number that cannot exist", () => {
    const count = { all: 0, refused: 0, unreal: 0, "another real number": 0 };
    for (const { national } of randomSamples("KZ", 60, isMobile)) {
      for (let extra = 0; extra < 10; extra += 1) {
        const { value } = enter("KZ", national + String(extra), "typed");
        count.all += 1;
        if (phoneProblem(value) !== null) count.refused += 1;
        // Told apart by the code table; the rest is `7 771…`, accepted without a +.
        else if (!isKnownPhone(value)) throw new Error(`warned: ${value}`);
        else count[parseExact(value)?.isValid() === true ? "another real number" : "unreal"] += 1;
      }
    }
    console.info(`KZ mobile and a stray digit, typed: ${JSON.stringify(count)}`);
    expect(count.all).toBe(600);
    expect(count.unreal / count.all).toBeLessThan(0.15);
  }, 60_000);

  // After a typed `+` nothing is read nationally, the default country's own code included.
  it.each<[CountryCode, string, string, boolean]>([
    ["DE", "+4949032220483", "+4949032220483", true],
    ["AF", "+932523067430", "+932523067430", false],
    ["TR", "+9027677703950", "+9027677703950", false],
    ["GA", "+241060368770", "+241060368770", false],
    ["WS", "006857261388", "+6857261388", true],
  ])("%s, %s stays %s", (country, text, e164, accepted) => {
    const got = enter(country, text, "typed");
    expect(got.value).toBe(e164);
    expect(phoneProblem(got.value) === null && known(got.value)).toBe(accepted);
  });

  it("an entry past the national length waits for the rest of the country's own code form", () => {
    const { steps } = enter("UZ", "998901234567", "typed");
    expect(steps.at(-1)).toBe("+998901234567");
    for (const step of steps.slice(9, -1)) expect(phoneProblem(step), step).toBe("incomplete");
  });
});

describe("random real numbers of every country", () => {
  const numbers = COUNTRIES.flatMap((country) => randomSamples(country));

  it("cover all but a few tiny plans", () => {
    expect(new Set(numbers.map((number) => number.country)).size).toBeGreaterThan(COUNTRIES.length * 0.9);
  });

  it("typed nationally: no keystroke adds a digit or passes through another valid number", () => {
    const wrong: string[] = [];
    for (const number of numbers) {
      const got = enter(number.country, number.national, "typed");
      if (got.value !== number.e164) wrong.push(`${number.country} ${number.national} -> ${got.value}`);
      for (const [index, step] of got.steps.entries()) {
        if (step.length > 1 + number.dial.length + index + 1) {
          wrong.push(`${number.country} ${number.national}: added digits, ${step}`);
        }
        if (known(step) && !number.e164.startsWith(step)) {
          wrong.push(`${number.country} ${number.national}: passed through ${step}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  }, 180_000);

  it.each(FORMS.flatMap((form) => [[form, "typed"] as const, [form, "pasted"] as const]))(
    "%s, %s: never another number",
    (form, how) => {
      const wrong: string[] = [];
      const count = { right: 0, "by the rule": 0, refused: 0, "sent with a warning": 0 };
      const mobiles = { all: 0, refused: 0 };
      for (const number of numbers) {
        const text = written(number, form);
        const got = enter(number.country, text, how);
        const result = outcome(number, text, got);
        if (isMobile(number)) {
          mobiles.all += 1;
          if (phoneProblem(got.value) !== null) mobiles.refused += 1;
        }
        if (result === "ANOTHER NUMBER") wrong.push(`${number.country} ${text} -> ${got.value}`);
        else if (result !== "not accepted silently") count[result] += 1;
        else count[phoneProblem(got.value) === null ? "sent with a warning" : "refused"] += 1;
      }
      console.info(
        `${form}, ${how}: ${JSON.stringify(count)} of ${String(numbers.length)}; ` +
          `mobiles refused ${String(mobiles.refused)} of ${String(mobiles.all)}`
      );
      expect(wrong).toEqual([]);
      expect(mobiles.all).toBeGreaterThan(300);
      // Real numbers a person could not enter: none today, half a percent at most.
      expect(mobiles.refused / mobiles.all).toBeLessThanOrEqual(0.005);
      expect(count.refused / numbers.length).toBeLessThanOrEqual(0.005);
    },
    180_000
  );

  it("one digit too many is never cut off or fitted into the selected country", () => {
    const wrong: string[] = [];
    let moved = 0;
    for (const number of numbers) {
      for (const extra of ["8", number.dial.charAt(0)]) {
        const got = enter(number.country, number.national + extra, "typed");
        // A plan with longer numbers takes the digit. The longer entry may also be a
        // trunk prefix and a real number, or the country's own code and a number.
        const entered = number.national + extra;
        const real =
          (got.value === `+${entered}` && entered.startsWith(number.dial)) ||
          (got.value === `+${number.dial}${entered.slice(1)}` && parseExact(got.value)?.isValid() === true);
        if (!got.value.startsWith(`+${number.dial}`)) moved += 1;
        if (known(got.value) && got.value !== number.e164 + extra && !real) {
          wrong.push(`${number.country} ${number.national}+${extra} -> ${got.value}`);
        }
      }
    }
    console.info(`one digit too many: ${String(moved)} of ${String(numbers.length * 2)} moved to another dial code`);
    expect(moved).toBe(0);
    expect(wrong).toEqual([]);
  }, 180_000);
});
