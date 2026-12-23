/**
 * The +7 code table against the library's full metadata, which is too large to
 * ship: a dependency update that moves a code fails here.
 */
import { expect, it } from "vitest";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";
import { hasCodeInUse } from "../src/model/phoneNumber.js";

it("lists exactly the codes the full metadata has numbers for", () => {
  const wrong: string[] = [];
  // Kazakh landlines are told apart by a fourth digit.
  const codes = Array.from({ length: 1000 }, (_, index) => String(index).padStart(3, "0")).flatMap((code) =>
    /^7[12]/.test(code) ? Array.from({ length: 10 }, (_, digit) => code + String(digit)) : [code]
  );
  for (const code of codes) {
    const owners = new Set<string>();
    for (let sample = 0; sample < 200; sample += 1) {
      const national = (code + String((sample * 7_654_321 + 1_234_567) % 10_000_000).padStart(7, "0")).slice(0, 10);
      const parsed = parsePhoneNumberFromString(`+7${national}`);
      if (parsed?.isValid() === true && parsed.nationalNumber === national) owners.add(parsed.country ?? "");
    }
    if (hasCodeInUse(code, "RU") !== owners.size > 0) wrong.push(`${code}: ${[...owners].join() || "unused"}`);
    if (owners.has("KZ") && !hasCodeInUse(code, "KZ")) wrong.push(`${code}: missing for KZ`);
  }
  expect(wrong).toEqual([]);
}, 60_000);
